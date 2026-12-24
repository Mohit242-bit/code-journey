# Runs one Python program and writes a diary of everything that it does. Used by engine/tape/run.js, never by people.
#   python3 record.py <folder for the diary> <folder of the project> <program.py or -m module> [arguments]
# How: the source text is read as a tree. Around every value and every line of the project we put a small call that notes it,
# and that gives the same value back. So the program does the same as always, only slower. Libraries are not changed.
# The words of the diary are explained in engine/tape/read.js.
import sys
AT_START = set(sys.modules)
import ast
import builtins
import hashlib
import io
import json
import marshal
import os
import importlib.machinery
import importlib.util
import signal
import threading
import tokenize
import types
import weakref

HERE = os.path.abspath(__file__)
MOST = int(os.environ.get('CJ_EVENTS') or 2400000)            # how many events we keep
# Compare looks two times at the same program. The second time everything lies at another place in the memory, so that an order that comes from there (a set of objects) changes too
SHAKE = int(os.environ.pop('CJ_SHAKE', 0))
shaken = [bytearray(600 + 16 * n) for n in range(SHAKE * 60)] + [bytes(16 * n) for n in range(1, SHAKE * 30)]
FIRST = bool(os.environ.get('CJ_FIRST'))                      # keep the beginning of a long run, and not its end
WINDOW, DEPTH = 64, 200                                       # how many values of a list, and how many new things at once
text = json.dumps


# ---------------------------------------------------------------- the diary

class Diary:
    def __init__(self, folder):
        self.folder, self.out, self.part, self.count = folder, [], 0, 0
        self.half = MOST if FIRST else max(1000, MOST // 2)
        self.file = open(os.path.join(folder, 'run.tape'), 'w', encoding='utf-8', errors='surrogatepass')
        self.sites = open(os.path.join(folder, 'run.sites'), 'w', encoding='utf-8', errors='surrogatepass')
        self.on, self.lost = True, False

    def flush(self):
        if self.on and self.out:
            lines, self.out[:] = ''.join(self.out), []
            self.file.write(lines)
            self.file.flush()

    def full(self):                                           # called every few thousand events
        self.count += len(self.out)
        self.flush()
        if self.count < self.half:
            return
        if FIRST:
            self.on = False
            with open(os.path.join(self.folder, 'run.short'), 'w') as f:
                f.write('1')
            return
        self.file.close()                                     # a long run: we only keep the last two parts
        name = os.path.join(self.folder, 'run.tape')
        os.replace(name, name + '.old')
        self.file = open(name, 'w', encoding='utf-8', errors='surrogatepass')
        self.count, self.part = 0, self.part + 1
        restart()


diary = None
out = []
older = {}                                                    # the same, from the part before this one
known = {}                                                    # id of an object -> [number, kind, last content, length, epoch, weak]
number = 0                                                    # how many objects we gave a number
epoch = 0                                                     # goes up when a library function could have changed something
files = {}                                                    # own file -> its number
codes = set()                                                 # own files, for "is this function ours?"
root = ''
ident = threading.get_ident
main = last_thread = ident()
thread_numbers = {main: 0}
getframe = sys._getframe


class Call:
    __slots__ = ('id', 'up', 'site', 'back', 'done', 'things', 'thread', 'sleepy', 'seen')      # seen: the lists and objects that this line read. A library function could change them

    def __init__(self, id, up, site):
        self.id, self.up, self.site, self.back, self.done, self.things, self.thread, self.sleepy, self.seen = id, up, site, up, False, [], last_thread, False, []


top = Call(0, None, 0)                                        # nothing of ours is running
cur = top
currents = {}                                                 # thread -> its call, while another thread runs
call_count = 0


def add(line):
    out.append(line)
    if len(out) > 8000:
        if diary.on:
            diary.full()
        else:
            del out[:]


def switch():                                                 # another thread goes on
    global last_thread, cur
    now = ident()
    currents[last_thread] = cur
    last_thread = now
    if now not in thread_numbers:
        thread_numbers[now] = len(thread_numbers)
        currents[now] = Call(0, None, 0)
        currents[now].thread = now
    cur = currents[now]
    add('T%d\n' % thread_numbers[now])


# ---------------------------------------------------------------- values

PLAIN = (list, tuple, dict, set, frozenset)
REPR = ('decimal', 'fractions', 'datetime', 'pathlib', 'uuid', 'numpy', 'pandas', 're', 'ipaddress', 'zoneinfo', 'torch', 'polars')


speaks, owns = {}, {}
of_type = type.__getattribute__                               # asks a class directly. Its own __getattribute__ does not run
of_object = object.__getattribute__


def in_class(t, name):
    """What a class or the classes above it have under this name, without running anything"""
    for c in of_type(t, '__mro__'):
        d = of_type(c, '__dict__')
        if name in d:
            return d[name]
    return None


def is_enum(t):
    return '_member_map_' in of_type(t, '__dict__')


def val(x):
    t = type(x)
    if t is int:
        return 'i%d' % x if -1 << 300 < x < 1 << 300 else 'r"a number with about %d digits"' % (x.bit_length() * 0.30103)
    if t is str:
        return 's' + text(x) if len(x) <= 300 else 'S%d %s' % (len(x), text(x[:300]))
    if t is float:
        return 'f%r' % x
    if x is None:
        return 'n'
    if t is bool:
        return 'T' if x else 'F'
    e = known.get(id(x))
    if e is not None and e[5] is t:
        return 'o%d' % e[0]
    return other(x, t)


def other(x, t):
    if issubclass(t, type) and own_type(x):
        return 'o%d' % register(x, t)
    if issubclass(t, type) or t in (types.FunctionType, types.BuiltinFunctionType, types.MethodType, types.ModuleType):
        if t is types.ModuleType:
            f = files.get(getattr(x, '__file__', None) or '')
            return 'm%d' % f if f is not None else 'k' + text('module ' + x.__name__)
        return 'k' + text('class ' + of_type(x, '__name__') if issubclass(t, type) else 'function ' + str(getattr(x, '__name__', '?')).replace('<lambda>', 'lambda'))
    if t is bytes or t is bytearray:
        return 'b' + text(repr(bytes(x[:100]))) if len(x) <= 100 else 'b' + text(repr(bytes(x[:100])) + '…')
    if t is slice:
        return 'r' + text(':'.join('' if v is None else str(v) for v in ((x.start, x.stop) if x.step is None else (x.start, x.stop, x.step)))[:80])
    if t is range or t is complex or t is type(Ellipsis) or t is type(NotImplemented):
        return 'r' + text(repr(x))
    if issubclass(t, int) or issubclass(t, str) or issubclass(t, float):       # an Enum, or a type that is made from int
        if is_enum(t):
            return 'r' + text(of_type(t, '__name__') + '.' + str(getattr(x, '_name_', None)))
        return val(int.__int__(x) if issubclass(t, int) else str.__str__(x) if issubclass(t, str) else float.__float__(x))
    if is_enum(t):
        return 'r' + text(of_type(t, '__name__') + '.' + str(of_object(x, '__dict__').get('_name_')))
    if t not in speaks:                                       # may we ask it for its text? Only if that runs no function of the project
        speaks[t] = str(of_type(t, '__module__') or '').split('.')[0] in REPR and not is_own(in_class(t, '__repr__'))
    if speaks[t]:
        try:
            r = repr(x)
        except Exception:
            r = of_type(t, '__name__')
        return 'r' + text(r if len(r) <= 300 else r[:300] + '…')
    return 'o%d' % register(x, t)


pending, busy = [], False


def forget(i, n):
    def gone(_):
        e = known.get(i)
        if e is not None and e[0] == n:
            del known[i]
        e = older.get(i)
        if e is not None and e[0] == n:
            del older[i]
    return gone


def register(x, t):
    """A list, a dictionary, an object: it gets a number, and we write down what is in it."""
    global number, busy
    i = id(x)
    before = older.pop(i, None) if older else None            # we know it from the part before: it keeps its number
    if before is not None and before[5] is t:
        n = before[0]
    else:
        number += 1
        n = number
    box = 'list' if issubclass(t, list) else 'dict' if issubclass(t, dict) else 'tuple' if issubclass(t, tuple) else 'set' if issubclass(t, (set, frozenset)) else 'deque' if of_type(t, '__name__') == 'deque' and of_type(t, '__module__') == 'collections' else 'object'
    if issubclass(t, type):
        box = 'class'
    if box == 'object' and not own_type(t):
        box = 'other'
    if issubclass(t, BaseException):
        box = 'error'
    weak = None
    if box in ('object', 'other', 'error', 'deque', 'set'):
        try:
            weak = weakref.ref(x, forget(i, n))
        except TypeError:
            pass
    e = known[i] = [n, box, {}, None, epoch, t, weak]
    add('n%d\t%s\t%s\n' % (n, box, of_type(x if box == 'class' else t, '__name__')))
    if box == 'other':
        return n
    pending.append((x, e))
    if not busy:
        busy = True
        try:
            k = 0
            while pending:
                y, f = pending.pop(0)
                k += 1
                if k > DEPTH:
                    f[4] = -1                                 # too many new things at once. We look again when somebody reads it
                    continue
                scan(y, f)
        finally:
            busy = False
            del pending[:]
    return n


def own_type(t):
    own = owns.get(t)
    if own is None:
        m = of_type(t, '__module__')
        own = owns[t] = isinstance(m, str) and (getattr(sys.modules.get(m), '__file__', None) in codes or m in ('__main__', 'types')) or in_class(t, '__dataclass_fields__') is not None
    return own


def content(x, box):
    """(length, [(key, value)])  Only reads, and never runs a function of the program. (isinstance() could: it asks for x.__class__)"""
    t = type(x)
    if box in ('list', 'tuple', 'deque'):
        n = list.__len__(x) if box == 'list' else tuple.__len__(x) if box == 'tuple' else len(x)
        if n <= WINDOW:
            return n, [(str(k), v) for k, v in enumerate(list.__iter__(x) if box == 'list' else tuple.__iter__(x) if box == 'tuple' else x)]
        get = list.__getitem__ if box == 'list' else tuple.__getitem__ if box == 'tuple' else type(x).__getitem__
        return n, [(str(k), get(x, k)) for k in range(WINDOW - 4)] + [(str(k), get(x, k)) for k in range(n - 4, n)]
    if box == 'dict':
        out_ = []
        for k in dict.__iter__(x):
            out_.append((k, dict.__getitem__(x, k)))
            if len(out_) >= WINDOW:
                break
        return dict.__len__(x), out_
    if box == 'set':
        out_ = []
        for v in (set.__iter__(x) if issubclass(t, set) else frozenset.__iter__(x)):
            out_.append((v, True))
            if len(out_) >= WINDOW:
                break
        return len(out_) if len(out_) < WINDOW else (set.__len__(x) if issubclass(t, set) else frozenset.__len__(x)), out_
    if box == 'class':                                        # the values that all objects of a class share
        out_ = [(k, v) for k, v in list(type.__getattribute__(x, '__dict__').items()) if not k.startswith('__') and not callable(v) and not hasattr(type(v), '__get__') and type(v).__name__ != 'member_descriptor'][:WINDOW]
        return len(out_), out_
    try:
        d = of_object(x, '__dict__')
    except AttributeError:
        d = {}
    out_ = [(k, v) for k, v in list(d.items())[:WINDOW] if isinstance(k, str)]
    for c in of_type(type(x), '__mro__'):
        names_ = of_type(c, '__dict__').get('__slots__', ())
        for s in ([names_] if isinstance(names_, str) else names_ if isinstance(names_, (tuple, list)) else ()):
            if s not in ('__dict__', '__weakref__'):
                d = of_type(c, '__dict__').get(s if not s.startswith('__') or s.endswith('__') else '_' + of_type(c, '__name__').lstrip('_') + s)
                try:                                          # straight from its place. By its name we could get a property of a class below, and that runs the program
                    if type(d) is types.MemberDescriptorType:
                        out_.append((s, d.__get__(x)))
                except AttributeError:
                    pass
    if issubclass(t, BaseException):
        out_ = [('message', str(x.args[0]) if x.args else '')] + out_
    return len(out_), out_


def scan(x, e, mark='U\n', deep=0):
    """Compares the content with what we know, and writes down the differences. U: nobody of us saw how it changed."""
    try:
        n, items = content(x, e[1])
    except Exception:                                         # it was changed by another thread in this moment
        return
    e[4] = epoch
    old, new, who, inside = e[2], {}, e[0], []
    if e[3] is None:                                          # we see it for the first time
        mark, e[3] = '', 0
    names = e[1] in ('dict', 'set')
    if e[1] == 'tuple' and old and [val(v) for _, v in items] != list(old.values()):      # a tuple never changes, so this is another one
        del known[id(x)]
        val(x)
        return
    for k, v in items:
        key = val(k) if names else k
        w = new[key] = val(v)
        if old.get(key) != w:
            if mark:
                add(mark)
                mark = ''
            add('o%d\t%s\t%s\n' % (who, key, w))
            if w[0] == 'o' and type(v) in PLAIN:
                inside.append(v)
    if (names or e[1] in ('object', 'error', 'class')) and not (names and n > WINDOW):              # of a list, the new length says enough
        for k in old:
            if k not in new:
                if mark:
                    add(mark)
                    mark = ''
                add('d%d\t%s\n' % (who, k))
    if n != e[3] or not n and not old:
        if mark:
            add(mark)
        add('z%d\t%d\n' % (who, n))
    e[2], e[3] = new, n
    if deep < 8:
        for v in inside[:16]:                                 # it came to this place just now. A list or a dictionary can lie where an old one was, and then we know only the old content
            f = known.get(id(v))
            if f is not None and f[5] is type(v) and f[3] is not None and (f[4] != epoch or len(v) != f[3]):
                scan(v, f, 'U\n', deep + 1)


def look(x, mark='U\n'):
    """Did somebody change this thing since we saw it last?"""
    e = known.get(id(x))
    if e is None or e[5] is not type(x):
        val(x)
    elif e[1] != 'other' and (e[4] != epoch or (e[1] in ('list', 'dict') and len(x) != e[3])):
        scan(x, e, mark)


# ---------------------------------------------------------------- what the changed program calls

def h_s(k):                                                   # a line begins
    if ident() != last_thread:
        switch()
    if cur.things:
        del cur.things[:]
    del cur.seen[:]
    add('s%d\n' % k)


def h_g(k, call):                                             # a line in a function that can sleep (yield, await)
    if ident() != last_thread:
        switch()
    if cur is not call:
        back_to(call)
    call.sleepy = True
    if k:
        h_s(k)


def back_to(call):
    global cur
    call.back = awake(getframe(2).f_back)                     # 0 is this function, 1 is h_g or h_z, 2 is the one that wakes up: who is above it?
    if call.back is call:
        call.back = call.up or top
    cur = call
    add('r%d\t%d\n' % (call.id, call.back.id))


def awake(f):
    """Which function of ours really runs now? One that waits (await) goes to sleep without telling us. f: here we begin to look, and go up"""
    if not cur.sleepy:
        return cur
    while f is not None:
        if f.f_code.co_filename in codes and f.f_code.co_name[0] != '<':
            for name in f.f_code.co_varnames + f.f_code.co_cellvars:
                if name.startswith('_cj_me'):
                    c = f.f_locals.get(name)
                    if type(c) is Call and c is not None:
                        return c
            break
        f = f.f_back
    c = cur
    while c is not None and c.sleepy:                         # up, and not back: two functions that wake each other would be a ring
        c = c.up
    return c or top


def h_v(k, x):                                                # the value of a name
    if ident() != last_thread:
        switch()
    w = val(x)
    if w[0] == 'o' and known[id(x)][1] != 'other':
        cur.seen.append(x)
        e = known.get(id(x))
        if e is not None and e[1] != 'other' and (e[4] != epoch or (e[1] in ('list', 'dict') and len(x) != e[3])):
            scan(x, e)
    add('v%d\t%s\n' % (k, w))
    return x


def h_e(k, x):                                                # the result of a calculation
    if ident() != last_thread:
        switch()
    fresh(x)
    add('v%d\t%s\n' % (k, val(x)))
    return x


def fresh(x):                                                 # nobody else has it: a new thing, at the place of an old one that is gone
    if type(x) in PLAIN and (id(x) in known or id(x) in older) and sys.getrefcount(x) <= FEW:
        known.pop(id(x), None)
        older.pop(id(x), None)


def h_new(x):                                                 # *args and **kwargs: Python makes them new for every call
    known.pop(id(x), None)
    older.pop(id(x), None)
    return x


def h_n(k, x):                                                # a new list, dictionary, …
    if ident() != last_thread:
        switch()
    known.pop(id(x), None)
    older.pop(id(x), None)
    cur.seen.append(x)
    add('v%d\t%s\n' % (k, val(x)))
    return x


def h_o(x):                                                   # the thing before a point or a bracket
    if ident() != last_thread:
        switch()
    cur.things.append(x)
    return x


def h_x(k):                                                   # the thing between the brackets
    cur.things.append(k)
    return k


def key_of(obj, key):
    e = known.get(id(obj))
    if e is not None and e[3] is None and e[1] != 'other':
        scan(obj, e)
    if e is not None and e[1] in ('dict', 'set'):
        return val(key)
    if type(key) is int:
        return str(key if key >= 0 or e is None else key + e[3])
    return val(key)


def ref(x):
    w = val(x)
    return w if w[0] in 'om' else 'o0'


def h_a(k, name, x):                                          # obj.name was read
    obj = cur.things.pop() if cur.things else None
    r, w = ref(obj), val(x)
    e = known.get(id(obj))
    if e is not None and e[1] in ('object', 'error') and name in e[2] and e[2][name] != w:
        scan(obj, e)
    if w[0] == 'o' and known[id(x)][1] != 'other':
        cur.seen.append(x)
        f = known.get(id(x))
        if f is not None and f[1] != 'other' and (f[4] != epoch or (f[1] in ('list', 'dict') and len(x) != f[3])):
            scan(x, f)
    add('a%d\t%s\t%s\t%s\n' % (k, r, name, w))
    return x


def h_i(k, x):                                                # obj[key] was read
    t = cur.things
    key = t.pop() if t else None
    obj = t.pop() if t else None
    if type(key) is slice:
        fresh(x)
    r, w = ref(obj), val(x)
    e = known.get(id(obj))
    q = key_of(obj, key)
    if e is not None and e[1] != 'other':
        if q in e[2]:
            if e[2][q] != w:
                scan(obj, e)
        elif e[1] == 'dict' and w[0] != 'k' or (e[1] == 'list' and type(key) is int):       # a place that was not in the part that we look at
            add('o%s\t%s\t%s\n' % (r[1:], q, w))
            if len(e[2]) < 4096:
                e[2][q] = w
    if w[0] == 'o' and known[id(x)][1] != 'other':
        cur.seen.append(x)
        look(x)
    add('a%d\t%s\t%s\t%s\n' % (k, r, q, w))
    return x


def h_w(k, x):                                                # a name got a value
    if ident() != last_thread:
        switch()
    w = val(x)
    if w[0] == 'o':
        look(x)
        w = val(x)
    add('w%d\t%s\n' % (k, w))
    return x


def h_u(k):                                                   # del name
    add('w%d\tu\n' % k)


def h_q(k):                                                   # obj.name = … or obj[key] = … was done
    t = cur.things
    if not t:
        return
    kind = k & 1
    k >>= 1
    key = t.pop() if kind else None
    obj = t.pop() if t else None
    look_now(obj, k, kind, key)


def look_now(obj, k, kind, key):
    e = known.get(id(obj))
    if e is None or e[5] is not type(obj):
        val(obj)
        e = known.get(id(obj))
        if e is None:
            return
    add('W%d\to%d\n' % (k, e[0]))                             # the next changes come from this place in the line
    if e[1] == 'other':
        return
    if e[1] == 'list' and kind and type(key) is int and len(obj) == e[3]:
        q = str(key if key >= 0 else key + e[3])
        try:
            w = val(list.__getitem__(obj, key))
        except IndexError:
            return
        e[2][q] = w
        add('o%d\t%s\t%s\n' % (e[0], q, w))
        return
    if e[1] == 'dict' and kind:
        q = val(key)
        try:
            w = val(dict.__getitem__(obj, key))
        except KeyError:
            return
        if q in e[2] or len(e[2]) < 4096:
            e[2][q] = w
        add('o%d\t%s\t%s\n' % (e[0], q, w))
        if len(obj) != e[3]:
            e[3] = len(obj)
            add('z%d\t%d\n' % (e[0], e[3]))
        return
    if not kind and e[1] in ('object', 'error', 'class'):
        name = names.get(k, '')
        try:
            w = val(object.__getattribute__(obj, name)) if e[1] != 'class' else val(getattr(obj, name))
        except AttributeError:
            w = None
        if w is not None and name in e[2]:
            e[2][name] = w
            add('o%d\t%s\t%s\n' % (e[0], name, w))
            return
    scan(obj, e, '')


names = {}                                                    # site of "obj.name = …" -> name

PURE = {len, print, str, int, float, bool, abs, min, max, sum, sorted, range, enumerate, zip, isinstance, issubclass, round, repr, ord, chr, type, id, hash, any, all, list, tuple, dict, set, frozenset, map, filter, reversed, input, open, divmod, pow, hex, bin, oct, callable, hasattr, getattr, iter, format, slice, super}
QUIET = {'get', 'keys', 'values', 'items', 'index', 'count', 'copy', 'join', 'split', 'strip', 'lower', 'upper', 'format', 'startswith', 'endswith', 'find', 'union', 'intersection', 'difference', 'issubset', 'issuperset'}


def is_own(f):
    t = type(f)
    if t is types.MethodType:
        f = f.__func__
        t = type(f)
    if t is types.FunctionType:
        c = f.__code__.co_filename
        if c in codes:
            return True
        w = getattr(f, '__wrapped__', None)
        return w is not None and w is not f and is_own(w)
    if issubclass(t, type):
        for c in of_type(f, '__mro__'):
            d = of_type(c, '__dict__')
            i = d.get('__init__') or d.get('__new__')
            if i is not None:
                return type(i) is types.FunctionType and i.__code__.co_filename in codes
        return False
    c = in_class(t, '__call__')
    return type(c) is types.FunctionType and c.__code__.co_filename in codes


def h_c(k, f):                                                # a function will be called
    if ident() != last_thread:
        switch()
    obj = None
    if k & 1:
        obj = cur.things.pop() if cur.things else None        # obj.method(…)
        e = known.get(id(obj))
        if type(obj) in (list, dict, set) or (e is not None and e[1] != 'other'):       # a generator is not looked at, and we may not keep it alive
            cur.seen.append(obj)
    own = is_own(f)
    pure = type(f) in (type, types.BuiltinFunctionType) and (f in PURE or type(obj) in (str, int, float, bytes, tuple) or (type(obj) in PLAIN and f.__name__ in QUIET))
    cur.things.append((f, own, pure))
    r = val(obj) if k & 1 else '-'
    add('c%d\t%s\t%s\n' % (k >> 1, '1' if own else '0', r))
    return f


def h_r(k, x):                                                # … and gave this back
    global epoch
    if ident() != last_thread:
        switch()
    t = cur.things
    f, own, pure = t.pop() if t and type(t[-1]) is tuple and len(t[-1]) == 3 else (None, True, True)
    if not own:
        if not pure:
            epoch += 1
            for y in cur.seen[-12:]:
                look(y, '')
        fresh(x)
    w = val(x)
    if w[0] == 'o' and known[id(x)][1] != 'other':
        cur.seen.append(x)
        look(x)
    add('v%d\t%s\n' % (k, w))
    return x


def h_t(k, x):                                                # is it true?
    if ident() != last_thread:
        switch()
    b = bool(x)
    add('t%d\t%d\n' % (k, b))
    return b


def h_f(k):                                                   # a new round of a for-loop
    if ident() != last_thread:
        switch()
    if cur.things:
        del cur.things[:]
    add('f%d\n' % k)


def h_l(k):                                                   # the for-loop has nothing left
    add('F%d\n' % k)


def h_in(k, values, outer=None):                              # a function starts
    global cur, call_count
    if ident() != last_thread:
        switch()
    call_count += 1
    if cur.sleepy:
        real = awake(getframe(1).f_back)
        if real is not cur:
            cur = real
            add('r%d\n' % cur.id)
    c = Call(call_count, cur, k)
    cur = c
    add('e%d\t%d\t%d\n' % (c.id, k, outer.id if outer is not None else 0))
    for i, x in enumerate(values):
        w = val(x)
        if w[0] == 'o':
            e = known.get(id(x))
            if e is not None and e[1] != 'other':
                scan(x, e)
                w = val(x)
        add('p%d\t%s\n' % (i, w))
    del cur.seen[:]
    return c


def h_b(k, x):                                                # return x
    if ident() != last_thread:
        switch()
    cur.done = True
    w = val(x)
    if w[0] == 'o':
        look(x)
    add('q%d\t%s\n' % (k, w))
    return x


def h_d():                                                    # the function came to its end without "return"
    cur.done = True


def h_out(call=None):                                         # the function is over
    global cur
    if ident() != last_thread:
        switch()
    c = call or cur
    if not c.done:
        e = sys.exc_info()[1]
        if e is not None and not isinstance(e, GeneratorExit):
            thrown(e)
    add('l%d\t%d\n' % (c.id, c.done))
    del c.seen[:]                                             # a list of ours may not keep things alive: a generator closes when nobody holds it
    if cur is c:                                              # a sleeping function can also be thrown away while others work
        cur = c.back or top


def h_y(k, call, x):                                          # yield x: the function sleeps
    global cur
    add('y%d\t%s\n' % (k, val(x)))
    del call.seen[:]
    cur = call.back or top
    return x


def h_z(k, call, x):                                          # … and wakes up again
    if ident() != last_thread:
        switch()
    if cur is not call:
        back_to(call)
    add('v%d\t%s\n' % (k, val(x)))
    return x


def h_h(k, name):                                             # except …: the exception is caught here
    if ident() != last_thread:
        switch()
    e = sys.exc_info()[1]
    if e is None:
        return
    n = thrown(e)
    if cur.things:
        del cur.things[:]
    add('h%d\t%d\n' % (k, n))
    if name:
        add('w%d\t%s\n' % (name, val(e)))


FEW = 0
errors = []                                                   # the last exceptions that we wrote down


def message(e):
    global out                                                # str(e) can run a function of the program: that does not belong to the story
    mine, before, out = out, number, []
    try:
        s = str(e)
    except Exception:
        s = ''
    out = mine
    for i in [i for i, x in list(known.items()) if x[0] > before]:
        del known[i]
    return s if len(s) < 500 else s[:500] + '…'


def elsewhere(name):
    """import shop fails, but the project has shop/ or shop.py: Python looked in the wrong folder."""
    name, todo, n = (name or '').split('.')[0], [root], 0
    while name and todo and n < 400:
        here = todo.pop(0)
        n += 1
        try:
            all_ = sorted(os.listdir(here))
        except OSError:
            continue
        for f in (name + '.py', name):
            if f in all_ and (f != name or os.path.isdir(os.path.join(here, f)) and any(x.endswith('.py') for x in os.listdir(os.path.join(here, f)))):
                return {'there': os.path.relpath(os.path.join(here, f), root), 'looked': os.path.relpath(sys.path[0] or os.getcwd(), root)}
        if here.count(os.sep) - root.count(os.sep) < 3:
            todo += [d for d in (os.path.join(here, x) for x in all_ if x[0] != '.' and x not in ('node_modules', '__pycache__', 'venv', 'env', 'site-packages')) if os.path.isdir(d) and not os.path.exists(os.path.join(d, 'pyvenv.cfg'))]
    return {}


def similar(e, name):                                         # is there a name that looks almost the same? Only for wrong names
    try:
        if isinstance(e, ModuleNotFoundError):
            return elsewhere(name)
        if isinstance(e, AttributeError):
            names_ = [n for n in dir(getattr(e, 'obj', None)) if not n.startswith('__')]
        elif isinstance(e, NameError):
            tb = e.__traceback__
            while tb.tb_next is not None and tb.tb_next.tb_frame.f_code.co_filename in codes:
                tb = tb.tb_next
            names_ = [n for n in list(tb.tb_frame.f_locals) + list(tb.tb_frame.f_globals) + dir(builtins) if not n.startswith('_')]
        else:
            return {}
        import difflib
        near = difflib.get_close_matches(name or '', names_, 1, 0.75)
        return {'near': near[0]} if near and near[0] != name else {}
    except Exception:
        return {}


def thrown(e):
    for n, x in errors:
        if x is e:
            return n
    n = errors[-1][0] + 1 if errors else 1
    errors.append((n, e))
    del errors[:-4]
    where, line = -1, 0
    tb = e.__traceback__
    deep = 0
    while tb is not None:                                     # the last line of ours on the way down
        f = files.get(tb.tb_frame.f_code.co_filename)
        if f is not None:
            where, line = f, tb.tb_lineno
        deep += 1
        tb = tb.tb_next
    extra = {}
    for a in ('name', 'obj', 'key'):
        v = getattr(e, a, None)
        if a == 'name' and isinstance(v, str):
            extra['name'] = v
    extra.update(similar(e, extra.get('name')))
    if type(e) is AttributeError and getattr(e, 'obj', None) is not None and not isinstance(e.obj, type):
        extra['bases'] = [of_type(c, '__name__') for c in of_type(type(e.obj), '__mro__') if c is not object][:12]
    if isinstance(e, KeyError) and e.args:
        extra['key'] = val(e.args[0])
    mro = [c.__name__ for c in type(e).__mro__ if c not in (object, BaseException)]
    add('x%d\t%s\t%s\t%d\t%d\t%s\n' % (n, type(e).__name__, text(message(e)), where, line, text([mro, extra])))
    return n


class Out(io.TextIOWrapper):                                  # what the program prints
    mark = 'P'

    def write(self, s):
        if isinstance(s, str) and s and not (foreign and cur is top):       # pytest prints between the tests. That is not the work of our last line
            if ident() != last_thread:
                switch()
            for i in range(0, min(len(s), 20000), 2000):
                add(self.mark + text(s[i:i + 2000]) + '\n')
        return super().write(s)


class Err(Out):
    mark = 'E'


# ---------------------------------------------------------------- changing the program

BLOCKS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)
COMPS = (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)
HIDDEN = {'locals', 'vars', 'dir', 'eval', 'exec', 'super', 'globals'}      # these look at the function that calls them
SIGNS = {ast.Add: '+', ast.Sub: '-', ast.Mult: '*', ast.Div: '/', ast.FloorDiv: '//', ast.Mod: '%', ast.Pow: '**', ast.LShift: '<<', ast.RShift: '>>', ast.BitOr: '|', ast.BitAnd: '&', ast.BitXor: '^', ast.MatMult: '@', ast.USub: '-', ast.UAdd: '+', ast.Invert: '~'}
MATCH = getattr(ast, 'Match', None)
site_count = 0
MARK = 0x5C0DE0C0DE5A170000000                                # in the changed code of a file, place 7 of this file is written as MARK + 7. See ready()
TWICE = MARK * 2                                              # and 7 * 2 + 1 as TWICE + 15


class Id(int):                                                # the number of a place, counted from the start of its file
    pass


def for_diary(v):                                             # 7.5 in the diary: place 7 of this file. No other number has a half
    return v + 0.5 if type(v) is Id else [for_diary(x) for x in v] if type(v) in (list, tuple) else v


class Scope:
    def __init__(self, kind, site, up):
        self.kind, self.site, self.up, self.bound, self.free, self.sleeps, self.inner, self.far = kind, site, up, set(), {}, False, False, False       # far: it uses a variable of a function around it


def bound_names(body, args=None):
    """All names that a function gives a value to."""
    got, away = set(), set()
    if args is not None:
        for a in args.posonlyargs + args.args + args.kwonlyargs + [args.vararg, args.kwarg]:
            if a is not None:
                got.add(a.arg)
    todo = list(body)
    while todo:
        n = todo.pop()
        if isinstance(n, BLOCKS):
            got.add(n.name)
            todo.extend(n.decorator_list)
            continue
        if isinstance(n, ast.Lambda):
            continue
        if isinstance(n, COMPS):                              # only a walrus leaves a comprehension
            todo.extend(x for x in ast.walk(n) if isinstance(x, ast.NamedExpr))
            continue
        if isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)):
            got.add(n.id)
        elif isinstance(n, (ast.Global, ast.Nonlocal)):
            away.update(n.names)
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            got.update((a.asname or a.name).split('.')[0] for a in n.names)
        elif isinstance(n, ast.ExceptHandler) and n.name:
            got.add(n.name)
        elif type(n).__name__ in ('MatchAs', 'MatchStar') and n.name:
            got.add(n.name)
        elif type(n).__name__ == 'MatchMapping' and n.rest:
            got.add(n.rest)
        todo.extend(ast.iter_child_nodes(n))
    return got - away


def sleeps(node):
    """Does this function have a yield or an await of its own?"""
    todo = list(node.body)
    while todo:
        n = todo.pop()
        if isinstance(n, (ast.Yield, ast.YieldFrom, ast.Await, ast.AsyncFor, ast.AsyncWith)):
            return True
        if not isinstance(n, FUNCTIONS + (ast.ClassDef,)):
            todo.extend(ast.iter_child_nodes(n))
    return False


class Change:
    def __init__(self, source, file, name):
        self.lines, self.file, self.name = source.split('\n'), file, name
        self.sites, self.fields = [], {}                      # fields: place of "obj.name = …" -> name
        self.scope = None
        self.comps = []                                       # names of the comprehensions around us
        self.wide = [not l.isascii() for l in self.lines]
        self.up = 0
        self.lambdas = set()

    # ---- places
    def col(self, line, c):                                   # Python counts bytes, we count letters like JavaScript does
        if line - 1 >= len(self.lines) or not self.wide[line - 1]:
            return c
        return len(self.lines[line - 1].encode('utf-8', 'surrogatepass')[:c].decode('utf-8', 'surrogatepass').encode('utf-16-le', 'surrogatepass')) // 2

    def site(self, node, kind, name='', **more):
        k = Id(len(self.sites) + 1)
        end = getattr(node, 'end_lineno', None) or node.lineno
        self.sites.append([k, self.up, self.file, node.lineno, self.col(node.lineno, node.col_offset), end, self.col(end, getattr(node, 'end_col_offset', None) or 0), kind, name, more])
        return k

    def more(self, k, **what):
        self.sites[k - 1][9].update(what)

    def under(self, k, f, *a, **more):
        old, self.up = self.up, k
        try:
            return f(*a, **more)
        finally:
            self.up = old

    # ---- small pieces of code
    def call(self, hook, node, *args):
        c = ast.Call(func=ast.Name(id='_cj_' + hook, ctx=ast.Load()), args=list(args), keywords=[])
        return self.at(c, node)

    def at(self, new, node):
        todo = [new]
        while todo:                                           # what stood in the program knows its place already
            n = todo.pop()
            if hasattr(n, 'lineno'):
                continue
            n.lineno, n.col_offset = node.lineno, node.col_offset
            n.end_lineno, n.end_col_offset = getattr(node, 'end_lineno', node.lineno), getattr(node, 'end_col_offset', node.col_offset)
            todo.extend(ast.iter_child_nodes(n))
        return new

    def num(self, k):
        return ast.Constant(value=MARK + k if k else 0)

    def num2(self, k, flag):
        return ast.Constant(value=TWICE + k * 2 + flag)

    def do(self, node, hook, *args):
        return self.at(ast.Expr(value=self.call(hook, node, *args)), node)

    def me(self, s=None, ctx=None):                           # the number of the call that runs now, in a variable of the function itself
        return ast.Name(id='_cj_me%d' % (s or self.scope).site, ctx=ctx or ast.Load())

    # ---- which variable is it?
    def where(self, name):
        for c in reversed(self.comps):
            if name in c[0]:
                return {'scope': 'c', 'owner': c[1]}
        s = self.scope
        if name in s.bound:
            return {'scope': 'g' if s.kind == 'module' else 'l' if s.kind == 'function' else 'k', 'owner': s.site}
        between, s = [s], s.up
        while s is not None:
            if s.kind == 'function' and name in s.bound:
                s.inner = True
                for q in between:
                    q.far = True
                return {'scope': 'f', 'owner': s.site}
            between.append(s)
            s = s.up
        return {'scope': 'g'}

    # ---------------------------------------------------------------- expressions

    def expr(self, n):
        """Gives (new code, number of the place)."""
        if n is None:
            return None, 0
        f = getattr(self, 'x_' + type(n).__name__, None)
        return f(n) if f else self.x_other(n)

    def x_other(self, n):
        k = self.site(n, 'other', type(n).__name__)
        self.under(k, self.inside, n)
        return n, k

    def inside(self, n):                                      # change everything in it, but not the thing itself
        for field, v in ast.iter_fields(n):
            if isinstance(v, ast.expr):
                setattr(n, field, self.expr(v)[0])
            elif isinstance(v, list):
                v[:] = [self.expr(x)[0] if isinstance(x, ast.expr) else x for x in v]
            elif isinstance(v, ast.keyword):
                v.value = self.expr(v.value)[0]

    def x_Constant(self, n):
        v = n.value
        return n, self.site(n, 'const', '', value=val(v) if type(v) in (int, float, str, bool, type(None), bytes, complex) else 'r"…"')

    def x_Name(self, n):
        if n.id == '__class__':
            return n, self.site(n, 'other')
        k = self.site(n, 'name', n.id, **self.where(n.id))
        return self.call('v', n, self.num(k), n), k

    def x_Attribute(self, n):
        k = self.site(n, 'attr', n.attr)
        n.value, o = self.under(k, self.expr, n.value)
        self.more(k, of=o)
        n.value = self.call('o', n.value, n.value)
        return self.call('a', n, self.num(k), ast.Constant(value=self.mangled(n.attr)), n), k

    def mangled(self, name):
        if name.startswith('__') and not name.endswith('__'):
            s = self.scope
            while s is not None:
                if s.kind == 'class':
                    return '_' + s.name.lstrip('_') + name
                s = s.up
        return name

    def x_Subscript(self, n):
        k = self.site(n, 'item')
        n.value, o = self.under(k, self.expr, n.value)
        n.slice, i = self.under(k, self.index, n.slice)
        self.more(k, of=o, key=i)
        n.value, n.slice = self.call('o', n.value, n.value), self.call('x', n.value, n.slice) if not self.has_slice(n.slice) else n.slice
        if self.has_slice(n.slice):                           # x[1:3] gives a new list
            self.more(k, slice=1)
            n.slice = self.call('x', n.value, self.as_slice(n.slice)) if isinstance(n.slice, ast.Slice) else n.slice
            if not isinstance(n.slice, ast.Call):             # x[1:3, 2]: only libraries like numpy know this
                n.value = n.value.args[0]
                return self.call('e', n, self.num(k), n), k
        return self.call('i', n, self.num(k), n), k

    def has_slice(self, s):
        return isinstance(s, ast.Slice) or (isinstance(s, ast.Tuple) and any(isinstance(e, ast.Slice) for e in s.elts))

    def as_slice(self, s):
        return self.at(ast.Call(func=ast.Name(id='_cj_slice', ctx=ast.Load()), args=[x if x is not None else ast.Constant(value=None) for x in (s.lower, s.upper, s.step)], keywords=[]), s if hasattr(s, 'lineno') else self.now)

    def index(self, s):
        if isinstance(s, ast.Slice):
            self.now = s
            for f in ('lower', 'upper', 'step'):
                if getattr(s, f) is not None:
                    setattr(s, f, self.expr(getattr(s, f))[0])
            return s, 0
        if isinstance(s, ast.Tuple) and self.has_slice(s):
            s.elts = [self.index(e)[0] for e in s.elts]
            return s, 0
        return self.expr(s)

    def x_Call(self, n):
        f = n.func
        plain = isinstance(f, ast.Name) and f.id in HIDDEN
        k = self.site(n, 'call', self.words(f))
        method, of, args = 0, 0, []
        if isinstance(f, ast.Attribute):
            method = 1
            f.value, of = self.under(k, self.expr, f.value)
            f.value = self.call('o', f.value, f.value)
        elif isinstance(f, ast.Name):
            of = self.under(k, self.site, f, 'name', f.id) if not plain else 0
        else:
            n.func, of = self.under(k, self.expr, f)
        for i, a in enumerate(n.args):
            if isinstance(a, ast.Starred):
                a.value, s = self.under(k, self.expr, a.value)
                args.append(['*', s])
            else:
                n.args[i], s = self.under(k, self.expr, a)
                args.append(['', s])
        for w in n.keywords:
            w.value, s = self.under(k, self.expr, w.value)
            args.append([w.arg or '**', s])
        self.more(k, of=of, args=args, method=method)
        if plain:
            return n if f.id == 'super' else self.call('e', n, self.num(k), n), k
        n.func = self.call('c', n.func, self.num2(k, method), n.func)
        return self.call('r', n, self.num(k), n), k

    def words(self, f):
        if isinstance(f, ast.Name):
            return f.id
        if isinstance(f, ast.Attribute):
            return f.attr
        return ''

    def x_BinOp(self, n):
        k = self.site(n, 'math', SIGNS.get(type(n.op), '?'))
        n.left, a = self.under(k, self.expr, n.left)
        n.right, b = self.under(k, self.expr, n.right)
        self.more(k, parts=[a, b])
        return self.call('e', n, self.num(k), n), k

    def x_UnaryOp(self, n):
        if isinstance(n.op, ast.Not):
            k = self.site(n, 'not')
            n.operand, a = self.under(k, self.expr, n.operand)
            self.more(k, parts=[a])
            return self.call('e', n, self.num(k), n), k
        if isinstance(n.operand, ast.Constant) and type(n.operand.value) in (int, float):
            return n, self.site(n, 'const', '', value=val(-n.operand.value if isinstance(n.op, ast.USub) else n.operand.value))
        k = self.site(n, 'math', SIGNS.get(type(n.op), '?'))
        n.operand, a = self.under(k, self.expr, n.operand)
        self.more(k, parts=[a])
        return self.call('e', n, self.num(k), n), k

    def x_Compare(self, n):
        k = self.site(n, 'compare', ' '.join({ast.Eq: '==', ast.NotEq: '!=', ast.Lt: '<', ast.LtE: '<=', ast.Gt: '>', ast.GtE: '>=', ast.Is: 'is', ast.IsNot: 'is not', ast.In: 'in', ast.NotIn: 'not in'}[type(o)] for o in n.ops))
        n.left, a = self.under(k, self.expr, n.left)
        parts = [a]
        for i, c in enumerate(n.comparators):
            n.comparators[i], b = self.under(k, self.expr, c)
            parts.append(b)
        self.more(k, parts=parts)
        return self.call('e', n, self.num(k), n), k

    def x_BoolOp(self, n):
        k = self.site(n, 'and' if isinstance(n.op, ast.And) else 'or')
        parts = []
        for i, v in enumerate(n.values):
            n.values[i], p = self.under(k, self.expr, v)
            parts.append(p)
        self.more(k, parts=parts)
        return self.call('e', n, self.num(k), n), k

    def x_IfExp(self, n):
        k = self.site(n, 'choice')
        n.test, t = self.under(k, self.expr, n.test)
        n.test = self.call('t', n.test, self.num(t), n.test)
        n.body, a = self.under(k, self.expr, n.body)
        n.orelse, b = self.under(k, self.expr, n.orelse)
        self.more(k, test=t, parts=[a, b])
        return self.call('e', n, self.num(k), n), k

    def x_JoinedStr(self, n):
        k = self.site(n, 'text')
        parts = []
        for v in n.values:
            if isinstance(v, ast.FormattedValue):
                v.value, p = self.under(k, self.expr, v.value)
                parts.append(p)
                if v.format_spec is not None:
                    for w in v.format_spec.values:
                        if isinstance(w, ast.FormattedValue):
                            w.value = self.under(k, self.expr, w.value)[0]
        self.more(k, parts=parts)
        return self.call('e', n, self.num(k), n), k

    x_TemplateStr = lambda self, n: (n, self.site(n, 'other'))

    def x_List(self, n):
        k = self.site(n, 'build', type(n).__name__.lower())
        parts = []
        for i, e in enumerate(n.elts):
            if isinstance(e, ast.Starred):
                e.value, p = self.under(k, self.expr, e.value)
                parts.append(0)
            else:
                n.elts[i], p = self.under(k, self.expr, e)
                parts.append(p)
        self.more(k, parts=parts)
        return self.call('n', n, self.num(k), n), k

    x_Tuple = x_Set = x_List

    def x_Dict(self, n):
        k = self.site(n, 'build', 'dict')
        keys, parts = [], []
        for i, (q, v) in enumerate(zip(n.keys, n.values)):
            if q is not None:
                n.keys[i], a = self.under(k, self.expr, q)
            n.values[i], b = self.under(k, self.expr, v)
            keys.append(a if q is not None else 0)
            parts.append(b if q is not None else 0)
        self.more(k, keys=keys, parts=parts)
        return self.call('n', n, self.num(k), n), k

    def comp(self, n):
        k = self.site(n, 'comp', type(n).__name__)
        lists = []
        for i, g in enumerate(n.generators):
            g.iter, s = self.under(k, self.expr, g.iter)
            lists.append([s, sorted(x.id for x in ast.walk(g.target) if isinstance(x, ast.Name))])
            self.comps.append((set(lists[-1][1]), k))
            checks = [self.under(k, self.expr, c) for c in g.ifs]
            g.ifs = [c[0] for c in checks]
            lists[-1].append([c[1] for c in checks])
        parts = []
        for f in ('key', 'value', 'elt'):
            if hasattr(n, f):
                new, p = self.under(k, self.expr, getattr(n, f))
                setattr(n, f, new)
                parts.append(p)
        del self.comps[len(self.comps) - len(n.generators):]
        self.more(k, parts=parts, lists=lists)
        return (n if isinstance(n, ast.GeneratorExp) else self.call('n', n, self.num(k), n)), k

    x_ListComp = x_SetComp = x_DictComp = x_GeneratorExp = comp

    def x_NamedExpr(self, n):
        k = self.site(n, 'walrus', n.target.id)
        n.value, v = self.under(k, self.expr, n.value)
        t = self.under(k, self.site, n.target, 'name', n.target.id, **{'from': v}, **self.where(n.target.id))
        self.more(k, parts=[v])
        return self.call('e', n, self.num(k), self.call('w', n, self.num(t), n)), k

    def x_Yield(self, n):
        k = self.site(n, 'yield')
        v, p = self.under(k, self.expr, n.value) if n.value is not None else (ast.Constant(value=None), 0)
        self.more(k, parts=[p])
        n.value = self.call('y', n, self.num(k), self.me(), v)
        return self.call('z', n, self.num(k), self.me(), n), k

    def x_YieldFrom(self, n):
        k = self.site(n, 'await')
        n.value, p = self.under(k, self.expr, n.value)
        self.more(k, parts=[p])
        return self.call('z', n, self.num(k), self.me(), n), k

    x_Await = x_YieldFrom

    def x_Lambda(self, n):
        k = self.site(n, 'function', 'lambda', params=self.params(n.args), lambda_=1)
        self.defaults(n.args, k)
        outer = self.scope
        s = self.scope = Scope('function', k, outer)
        s.bound = bound_names([], n.args)
        self.lambdas.add(k)
        comps, self.comps = self.comps, []                    # a lambda in a comprehension
        if comps:
            self.comps = comps[:]
        body, b = self.under(k, self.expr, n.body)
        self.scope, self.comps = outer, comps
        start = self.call('in', n, self.num(k), self.values(n.args), *(self.outer(outer) if s.far else []))      # without need, no hidden variable: some libraries exchange the code of a function, and then the number of these must fit
        # (start, result)[1], and the end is always noted: _cj_lam calls the body as a function
        inner = ast.Lambda(args=ast.arguments(posonlyargs=[], args=[], vararg=None, kwonlyargs=[], kw_defaults=[], kwarg=None, defaults=[]), body=self.call('b', n, self.num(b), body))
        n.body = self.call('lam', n, start, self.at(inner, n))
        return n, k

    def outer(self, s):                                       # the call in which this function was made: from there it knows more variables
        while s is not None and s.kind == 'class':
            s = s.up
        if s is None or s.kind != 'function' or s.site in self.lambdas:
            return []
        s.inner = True
        return [self.me(s)]

    def params(self, a):
        return [x.arg for x in a.posonlyargs + a.args] + (['*' + a.vararg.arg] if a.vararg else []) + [x.arg for x in a.kwonlyargs] + (['**' + a.kwarg.arg] if a.kwarg else [])

    def values(self, a):
        name = lambda p: ast.Name(id=p.lstrip('*'), ctx=ast.Load())
        return ast.Tuple(elts=[self.call('new', a.kwarg if p[1] == '*' else a.vararg, name(p)) if p[0] == '*' else name(p) for p in self.params(a)], ctx=ast.Load())

    def defaults(self, a, k):                                 # they are calculated once, when Python reads the def line
        both = [self.expr(d) for d in a.defaults], [self.expr(d) if d is not None else (None, 0) for d in a.kw_defaults]
        a.defaults, a.kw_defaults = [d[0] for d in both[0]], [d[0] for d in both[1]]
        self.more(k, defaults=[d[1] for d in both[0] + both[1] if d[1]])

    # ---------------------------------------------------------------- the left side of =

    def target(self, t, source, after):
        """Notes every name and place that gets a value. after: code that runs when the value is there."""
        if isinstance(t, ast.Name):
            k = self.site(t, 'name', t.id, **{'from': source, 'set': 1}, **self.where(t.id))
            after.append(self.do(t, 'w', self.num(k), ast.Name(id=t.id, ctx=ast.Load())))
        elif isinstance(t, ast.Attribute):
            k = self.site(t, 'attr', t.attr, **{'from': source, 'set': 1})
            t.value, o = self.under(k, self.expr, t.value)
            self.more(k, of=o)
            self.fields[int(k)] = self.mangled(t.attr)
            t.value = self.call('o', t.value, t.value)
            after.insert(0, self.do(t, 'q', self.num2(k, 0)))
        elif isinstance(t, ast.Subscript):
            k = self.site(t, 'item', '', **{'from': source, 'set': 1})
            t.value, o = self.under(k, self.expr, t.value)
            t.slice, i = self.under(k, self.index, t.slice)
            self.more(k, of=o, key=i)
            t.value = self.call('o', t.value, t.value)
            if isinstance(t.slice, ast.Slice):
                t.slice = self.call('x', t.value, self.as_slice(t.slice))
            elif not self.has_slice(t.slice):
                t.slice = self.call('x', t.value, t.slice)
            else:
                t.value = t.value.args[0]
                return
            after.insert(0, self.do(t, 'q', self.num2(k, 1)))
        elif isinstance(t, ast.Starred):
            self.target(t.value, 0, after)
        elif isinstance(t, (ast.Tuple, ast.List)):
            parts = self.sites[source - 1][9].get('parts') if source and self.sites[source - 1][7] == 'build' else None
            star = next((i for i, x in enumerate(t.elts) if isinstance(x, ast.Starred)), len(t.elts))
            for i, e in enumerate(t.elts):
                if parts and len(parts) == len(t.elts) and not any(isinstance(x, ast.Starred) for x in t.elts):
                    self.target(e, parts[i], after)
                else:
                    before = len(self.sites)
                    self.target(e, source, after)
                    for s in self.sites[before:]:
                        if s[9].get('set') and i == star:
                            s[9]['rest'] = source             # name, *rest = …: the things that are left
                        elif s[9].get('set'):
                            s[9]['nth'] = i if i < star else i - len(t.elts)      # smaller than 0: counted from the end

    # ---------------------------------------------------------------- lines

    def body(self, list_, k=None):
        out_ = []
        for n in list_:
            out_.extend(self.stmt(n) if k is None else self.under(k, self.stmt, n))
        return out_

    def step(self, n, k):
        return self.do(n, 'g', self.num(k), self.me()) if self.scope.sleeps else self.do(n, 's', self.num(k))

    def stmt(self, n):
        f = getattr(self, 's_' + type(n).__name__, None)
        if f:
            return f(n)
        k = self.site(n, 'line', type(n).__name__)
        self.under(k, self.inside, n)
        return [self.step(n, k), n]

    def s_FunctionDef(self, n):
        k = self.site(n, 'function', self.full(n.name), params=self.params(n.args), class_=self.scope.name if self.scope.kind == 'class' else '')
        n.decorator_list = [self.expr(d)[0] for d in n.decorator_list]
        self.defaults(n.args, k)
        outer = self.scope
        s = self.scope = Scope('function', k, outer)
        s.bound, s.sleeps = bound_names(n.body, n.args), sleeps(n)
        comps, self.comps = self.comps, []
        doc = [n.body[0]] if isinstance(n.body[0], ast.Expr) and isinstance(n.body[0].value, ast.Constant) and isinstance(n.body[0].value.value, str) else []
        first = n.body[len(doc)] if len(n.body) > len(doc) else n.body[0]
        body = self.under(k, self.body, n.body[len(doc):])
        self.comps, self.scope = comps, outer
        start = self.call('in', first, self.num(k), self.values(n.args), *(self.outer(outer) if s.far else []))
        need = s.sleeps or s.inner
        begin = ast.Assign(targets=[self.me(s, ast.Store())], value=start) if need else ast.Expr(value=start)
        self.at(begin, first)
        finish = self.do(first, 'out', *([self.me(s)] if need else []))
        body.append(self.do(n.body[-1], 'd'))
        t = self.at(ast.Try(body=body, handlers=[], orelse=[], finalbody=[finish]), first)
        n.body = doc + [begin, t]
        if s.sleeps:
            self.more(k, sleeps=1)
        return [n]

    s_AsyncFunctionDef = s_FunctionDef

    def full(self, name):
        s, out_ = self.scope, name
        while s is not None and s.kind == 'class':
            out_, s = s.name + '.' + out_, s.up
        return out_

    def s_ClassDef(self, n):
        k = self.site(n, 'class', n.name)
        n.decorator_list = [self.expr(d)[0] for d in n.decorator_list]
        n.bases = [self.expr(b)[0] for b in n.bases]
        for w in n.keywords:
            w.value = self.expr(w.value)[0]
        s = self.scope = Scope('class', k, self.scope)
        s.name, s.bound = n.name, bound_names(n.body)
        n.body = self.under(k, self.body, n.body)
        self.scope = s.up
        return [n]

    def s_Import(self, n):                                    # only a step if it runs a file of ours: then its own lines are noted
        k = self.site(n, 'import')
        after = []
        if self.scope.kind != 'class' and not any(a.name == '*' for a in n.names):
            for a in n.names:
                name = (a.asname or a.name).split('.')[0]
                t = self.under(k, self.site, n, 'name', name, set=1, module=(n.module or '') if isinstance(n, ast.ImportFrom) else '', what=a.name, **self.where(name))
                after.append(self.do(n, 'imp', self.num(t), ast.Name(id=name, ctx=ast.Load())))
        return [n] + after

    s_ImportFrom = s_Import

    def s_Global(self, n):
        return [n]

    s_Nonlocal = s_Pass = s_TypeAlias = s_Global

    def s_Expr(self, n):
        if isinstance(n.value, ast.Constant):
            return [n]
        k = self.site(n, 'line', 'expr')
        n.value, v = self.under(k, self.expr, n.value)
        self.more(k, value=v)
        return [self.step(n, k), n]

    def s_Assign(self, n):
        k = self.site(n, 'line', 'assign')
        n.value, v = self.under(k, self.expr, n.value)
        after = []
        for t in n.targets:
            mine = []
            self.under(k, self.target, t, v, mine)
            after = mine + after if len(n.targets) > 1 else mine
        self.more(k, value=v)
        return [self.step(n, k), n] + ([] if self.scope.kind == 'class' and any(self.is_slot(t) for t in n.targets) else after)

    def is_slot(self, t):
        return isinstance(t, ast.Name) and t.id.startswith('__')

    def s_AnnAssign(self, n):
        if n.value is None:
            return [n]
        k = self.site(n, 'line', 'assign')
        n.value, v = self.under(k, self.expr, n.value)
        after = []
        self.under(k, self.target, n.target, v, after)
        self.more(k, value=v)
        return [self.step(n, k), n] + after

    def s_AugAssign(self, n):
        k = self.site(n, 'line', 'augment', sign=SIGNS.get(type(n.op), '?') + '=')
        m = self.under(k, self.site, n, 'math', SIGNS.get(type(n.op), '?'))
        old, before = 0, []
        if isinstance(n.target, ast.Name):
            old = self.under(m, self.site, n.target, 'name', n.target.id, **self.where(n.target.id))
            before.append(self.do(n.target, 'v', self.num(old), ast.Name(id=n.target.id, ctx=ast.Load())))
        n.value, v = self.under(m, self.expr, n.value)
        after = []
        self.under(k, self.target, n.target, m, after)
        self.more(m, parts=[old, v], augment=1)
        self.more(k, value=m)
        return [self.step(n, k)] + before + [n] + after

    def s_Return(self, n):
        k = self.site(n, 'line', 'return')
        v, p = self.under(k, self.expr, n.value) if n.value is not None else (ast.Constant(value=None), 0)
        self.more(k, value=p)
        n.value = self.call('b', n, self.num(p), v)
        return [self.step(n, k), n]

    def s_Delete(self, n):
        k = self.site(n, 'line', 'del')
        after = []
        for t in n.targets:
            if isinstance(t, ast.Name):
                q = self.under(k, self.site, t, 'name', t.id, set=1, **self.where(t.id))
                after.append(self.do(t, 'u', self.num(q)))
            else:
                self.under(k, self.target, t, 0, after)
        return [self.step(n, k), n] + after

    def test(self, n, k):
        new, t = self.under(k, self.expr, n)
        self.more(k, test=t)
        return new, t

    def s_If(self, n):
        k = self.site(n, 'if')
        n.test, t = self.test(n.test, k)
        n.test = self.call('t', n.test, self.num(k), n.test)
        n.body = self.body(n.body, self.branch(n.body, k, 1))
        n.orelse = self.body(n.orelse, self.branch(n.orelse, k, 0)) if n.orelse else []
        return [self.step(n, k), n]

    def branch(self, body, k, yes):                           # the lines that only run if the answer was yes, or no
        return self.under(k, self.span, body, 'yes' if yes else 'else')

    def span(self, body, name):
        a, b = body[0], body[-1]
        both = ast.Pass(lineno=a.lineno, col_offset=a.col_offset, end_lineno=b.end_lineno, end_col_offset=b.end_col_offset)
        return self.site(both, 'branch', name)

    def s_Assert(self, n):
        k = self.site(n, 'line', 'assert')
        n.test, t = self.test(n.test, k)
        n.test = self.call('t', n.test, self.num(k), n.test)
        if n.msg is not None:
            n.msg = self.under(k, self.expr, n.msg)[0]
        return [self.step(n, k), n]

    def s_While(self, n):
        k = self.site(n, 'while')
        test, t = self.test(n.test, k)
        first = self.call('g', n.test, self.num(k), self.me()) if self.scope.sleeps else self.call('s', n.test, self.num(k))
        # (step, test)[1]: every round begins with a look at the check
        n.test = self.call('t', n.test, self.num(k), ast.Subscript(value=ast.Tuple(elts=[first, test], ctx=ast.Load()), slice=self.old_index(ast.Constant(value=1)), ctx=ast.Load()))
        n.body = self.body(n.body, self.branch(n.body, k, 1))
        n.orelse = self.body(n.orelse, k) if n.orelse else []
        return [n]

    def old_index(self, x):
        return ast.Index(value=x) if sys.version_info < (3, 9) else x

    def s_For(self, n):
        k = self.site(n, 'for')
        n.iter, v = self.under(k, self.expr, n.iter)
        after = []
        self.under(k, self.target, n.target, v, after)
        for s in self.sites[k - 1:]:
            if s[9].get('set'):
                s[9]['each'] = 1
        self.more(k, value=v)
        body = self.body(n.body, self.branch(n.body, k, 1))
        n.body = ([self.do(n.target, 'g', self.num(0), self.me())] if self.scope.sleeps else []) + [self.do(n.target, 'f', self.num(k))] + after + body
        n.orelse = [self.do(n.target, 'l', self.num(k))] + (self.body(n.orelse, k) if n.orelse else [])
        return [self.step(n, k), n]

    s_AsyncFor = s_For

    def s_With(self, n):
        k = self.site(n, 'line', 'with')
        after = []
        for i in n.items:
            i.context_expr, v = self.under(k, self.expr, i.context_expr)
            if i.optional_vars is not None:
                self.under(k, self.target, i.optional_vars, v, after)
        n.body = after + self.body(n.body, k)
        return [self.step(n, k), n]

    s_AsyncWith = s_With

    def s_Raise(self, n):
        k = self.site(n, 'line', 'raise')
        for f in ('exc', 'cause'):
            if getattr(n, f) is not None:
                new, v = self.under(k, self.expr, getattr(n, f))
                setattr(n, f, new)
                if f == 'exc':
                    self.more(k, value=v)
        return [self.step(n, k), n]

    def s_Try(self, n):
        k = self.site(n, 'try')
        n.body = self.body(n.body, k)
        for h in n.handlers:
            q = self.under(k, self.site, h, 'except', h.name or '')
            if h.type is not None and not isinstance(h.type, (ast.Name, ast.Attribute, ast.Tuple)):
                h.type = self.under(q, self.expr, h.type)[0]
            t = self.under(q, self.site, h, 'name', h.name, set=1, **self.where(h.name)) if h.name else 0
            h.body = [self.do(h, 'g', self.num(0), self.me())] * bool(self.scope.sleeps) + [self.do(h, 'h', self.num(q), self.num(t))] + self.body(h.body, q) + ([self.do(h.body[-1], 'u', self.num(t))] if t else [])        # Python forgets the name here
        n.orelse = self.body(n.orelse, k)
        n.finalbody = self.body(n.finalbody, k)
        return [n]

    s_TryStar = s_Try

    def s_Match(self, n):
        k = self.site(n, 'match')
        n.subject, v = self.under(k, self.expr, n.subject)
        self.more(k, value=v)
        for c in n.cases:
            q = self.under(k, self.span, [c.pattern, c.body[-1]], 'case')
            if c.guard is not None:
                c.guard = self.under(q, self.expr, c.guard)[0]
            after = [self.do(c.body[0], 'case', self.num(q))]
            for x in ast.walk(c.pattern):
                name = getattr(x, 'name', None) or getattr(x, 'rest', None)
                if name and isinstance(name, str) and type(x).__name__ in ('MatchAs', 'MatchStar', 'MatchMapping'):
                    t = self.under(q, self.site, x, 'name', name, set=1, **{'from': v}, **self.where(name))
                    after.append(self.do(c.body[0], 'w', self.num(t), ast.Name(id=name, ctx=ast.Load())))
            c.body = after + self.body(c.body, q)
        return [self.step(n, k), n]

    # ---------------------------------------------------------------- a whole file

    def module(self, tree):
        k = self.site(ast.Pass(lineno=1, col_offset=0, end_lineno=max(1, len(self.lines)), end_col_offset=0), 'module', self.name)
        self.scope = Scope('module', k, None)
        self.scope.bound = bound_names(tree.body)
        n = 0                                                 # a text at the top, and "from __future__", must stay first
        if tree.body and isinstance(tree.body[0], ast.Expr) and isinstance(tree.body[0].value, ast.Constant) and isinstance(tree.body[0].value.value, str):
            n = 1
        while n < len(tree.body) and isinstance(tree.body[n], ast.ImportFrom) and tree.body[n].module == '__future__':
            n += 1
        head, rest = tree.body[:n], tree.body[n:]
        body = self.under(k, self.body, rest)
        tree.body = head + body
        return tree, k


def h_lam(call, body):
    try:
        return body()
    finally:
        h_out(call)


def h_case(k):
    add('t%d\t1\n' % k)


def h_imp(k, x):
    m = None
    if type(x) is not types.ModuleType:
        w = val(x)
        if w[0] == 'k':
            return
        add('w%d\t%s\n' % (k, w))


def change(data, file):
    """The text of an own file -> (code that notes everything, number of the module)."""
    global site_count
    kept = keep_name(data, file)
    try:
        with open(kept[0], 'rb') as f:
            found = f.read(32) == kept[1] and marshal.loads(f.read())
    except (OSError, ValueError, EOFError, TypeError):        # not there, or only half of it
        found = None
    if not found:
        source = decode(data)
        tree = ast.parse(source, file)
        name = os.path.splitext(os.path.basename(file))[0]
        c = Change(source.replace('\r\n', '\n').replace('\r', '\n').replace('\f', ' '), 0, name)
        tree, _ = c.module(tree)
        found = compile(tree, file, 'exec', dont_inherit=True), source, len(c.sites), ''.join(text(for_diary(s[:9]) + [{k: for_diary(v) for k, v in s[9].items()}]) + '\n' for s in c.sites), c.fields
        keep_it(kept, found)
    code, source, many, sites, fields = found
    if file not in files:
        files[file] = len(files)
        codes.add(file)
    base = site_count
    site_count += many
    for k, name in fields.items():
        names[base + k] = name
    diary.sites.write(text(['F', files[file], file, source, base]) + '\n' + sites)
    diary.sites.flush()
    return ready(code, base, many), base + 1


def ready(code, base, many):
    """In the kept code the places count from 1. Here every place gets its number in this run."""
    def one(v):
        if type(v) is types.CodeType:
            return ready(v, base, many)
        if type(v) is int and v > MARK:
            if v <= MARK + many:
                return v - MARK + base
            if TWICE < v <= TWICE + many * 2 + 1:
                return v - TWICE + base * 2
        return v
    return code.replace(co_consts=tuple([one(v) for v in code.co_consts]))


# Changing a file takes much longer than running it. So the changed code is kept in .journey/cache, like Python does it with .pyc files.
def keep_name(data, file):
    global me
    if me is None:
        with open(HERE, 'rb') as f:
            me = hashlib.sha256(f.read() + sys.version.encode()).digest()
    return os.path.join(cache, hashlib.sha256(file.encode('utf-8', 'surrogatepass')).hexdigest()[:24]) if cache else '', hashlib.sha256(me + data).digest()


def keep_it(kept, found):
    global not_program
    if not cache:
        return
    not_program = ident()                                     # this is our own work. See watch()
    try:
        os.makedirs(cache, exist_ok=True)
        half = '%s.%d.%d' % (kept[0], os.getpid(), threading.get_ident())
        with open(half, 'wb') as f:
            f.write(kept[1] + marshal.dumps(found))
        os.replace(half, kept[0])                             # at once: another run never sees half of a file
    except (OSError, ValueError):                             # a full disk is no reason to stop
        pass
    not_program = 0


me, cache, not_program, only, foreign = None, '', 0, '', False


def decode(data):
    form, _ = tokenize.detect_encoding(io.BytesIO(data).readline)
    return io.IncrementalNewlineDecoder(None, True).decode(data.decode(form))


# ---------------------------------------------------------------- loading files of the project

def is_ours(file):
    if not file or not file.endswith('.py'):
        return False
    f = os.path.abspath(file)
    if not f.startswith(root + os.sep) or f == HERE:
        return False
    rest = f[len(root) + 1:].split(os.sep)
    return not any(p in ('site-packages', 'dist-packages', 'node_modules', '__pycache__', '.venv', 'venv', 'env', '.tox', '.journey') or os.path.exists(os.path.join(root, *rest[:i + 1], 'pyvenv.cfg')) for i, p in enumerate(rest[:-1]))


def install():
    PathFinder, SourceFileLoader = importlib.machinery.PathFinder, importlib.machinery.SourceFileLoader

    class Loader(SourceFileLoader):
        def get_code(self, fullname):                         # never from the cache, and never into it
            path = self.get_filename(fullname)
            try:
                code, self.site = change(self.get_data(path), path)
                return code
            except RecursionError:                            # a line that is too deep for us: take it as it is
                self.site = 0
                return compile(self.get_data(path), path, 'exec', dont_inherit=True)

        def exec_module(self, module):
            code = self.get_code(module.__name__)
            if not self.site:
                exec(code, module.__dict__)
                return
            c = h_in(self.site, ())
            try:
                exec(code, module.__dict__)
                c.done = True
            finally:
                h_out(c)

    class Unittest(SourceFileLoader):                         # when unittest is loaded, we ask it to tell us about red tests
        def exec_module(self, module):
            super().exec_module(module)
            if hasattr(module, 'TestResult'):
                red_unittest(module.TestResult)
            elif only:
                only_this(module.BaseTestSuite, only)

    class Finder:
        def find_spec(self, name, path=None, target=None):
            spec = PathFinder.find_spec(name, path, target)
            if name in ('unittest.result', 'unittest.suite') and spec is not None and type(spec.loader) is SourceFileLoader:
                spec.loader = Unittest(spec.loader.name, spec.loader.path)
                return spec
            if spec is not None and type(spec.loader) is SourceFileLoader and is_ours(spec.origin):
                spec.loader = Loader(spec.loader.name, spec.loader.path)
                return spec
            return None

    if 'unittest.result' in sys.modules:
        red_unittest(sys.modules['unittest.result'].TestResult)
    sys.meta_path.insert(0, Finder())


# ---------------------------------------------------------------- tests

def red(e, name):
    """A test failed: a library caught this exception, and the program goes on."""
    if diary.on and isinstance(e, BaseException):
        add('Y%d\t%s\n' % (thrown(e), text(name)))


def red_unittest(result):
    for name in ('addError', 'addFailure', 'addSubTest'):
        def new(self, test, *a, old=getattr(result, name)):
            old(self, test, *a)
            if a[-1] is not None:                             # a part of a test (subTest) also comes here when it is fine
                red(a[-1][1], str(a[0] if len(a) > 1 else test))
                self.stop()                                   # the first red test is the interesting one
        setattr(result, name, new)


def test_id(test):                                            # a part of a test (subTest) belongs to the test around it
    return getattr(test, 'test_case', test).id()


def only_this(suite, wanted):                                 # unittest: all other tests stay out
    def add_test(self, test, old=suite.addTest):
        if not hasattr(test, 'id') or test_id(test) == wanted:
            old(self, test)
    suite.addTest = add_test


class Red:                                                    # the same for pytest
    def pytest_exception_interact(self, node, call, report):
        red(call.excinfo.value, node.nodeid)


def start_pytest(words):
    """Like python3 -m pytest. It may not change the text of the test files (we do that), may not write into the project, and stops after the first red test."""
    import pytest

    class Only:                                               # we know already which test is red: all others stay out
        def pytest_collection_modifyitems(self, session, config, items):
            items[:] = [x for x in items if x.nodeid == only]

        if int(pytest_version()) >= 7:
            def pytest_ignore_collect(self, collection_path, config):
                if collection_path.suffix == '.py' and collection_path.name not in ('conftest.py', '__init__.py') and collection_path != config.rootpath / only.split('::')[0]:
                    return True
    sys.exit(int(pytest.main(for_pytest(words, '--assert=plain', '--maxfail=1'), plugins=[Red()] + [Only()] * bool(only))))


def pytest_version():
    import pytest
    return pytest.__version__.split('.')[0]


def for_pytest(words, *more):
    words = ['-p', 'no:cacheprovider', *more] + words
    if more and int(pytest_version()) >= 6 and not any(w == '-s' or w.startswith('--capture') for w in words):
        words.insert(0, '--capture=tee-sys')                  # what a test prints is noted too
    for module, option in (('xdist', '-n0'), ('pytest_cov', '--no-cov')):      # other processes have no diary
        if importlib.util.find_spec(module) is not None:
            words.append(option)
    return words


class Look:
    """python3 record.py --first <file> -m pytest …: runs the tests as they are, without a diary, and only writes down which ones are red.
    Then the diary is made for one test. So nobody waits for the green ones."""
    def __init__(self, file):
        self.file, self.green, self.reds, self.broken, self.since, self.session = file, 0, [], False, 0, None

    def write(self, over=False):
        with open(self.file, 'w', encoding='utf-8') as f:
            json.dump({'green': self.green, 'red': self.reds, 'broken': self.broken, 'over': over}, f)

    def red(self, name):
        import time
        self.since = self.since or time.monotonic()
        if name not in self.reds:
            self.reds.append(name)
            self.write()
        return time.monotonic() - self.since > 3              # a few more names are good to know, but nobody should wait for them

    # ---- pytest calls these
    def pytest_sessionstart(self, session):
        self.session = session

    def pytest_collectreport(self, report):                   # a file with tests that could not even be loaded
        if report.failed:
            self.broken = True
            self.red(report.nodeid)

    def pytest_runtest_logreport(self, report):
        if report.failed and self.red(report.nodeid):
            self.session.shouldstop = 'enough red tests'
        self.green += report.when == 'call' and report.passed

    def start(self, kit, words):
        sys.path[0] = os.getcwd()
        step_aside(sys.path[0])
        if kit == 'pytest':
            import pytest
            code = int(pytest.main(for_pytest(words), plugins=[self]))
        else:
            import unittest
            look, result = self, unittest.TestResult
            for name in ('addError', 'addFailure', 'addSubTest', 'addSuccess'):
                def new(self, test, *a, old=getattr(result, name), name=name):
                    old(self, test, *a)
                    if name == 'addSuccess':
                        look.green += 1
                    elif a[-1] is not None and look.red(test_id(test)):
                        self.stop()
                setattr(result, name, new)
            sys.argv[:] = ['python3 -m unittest'] + words
            code = int(not unittest.main(module=None, exit=False).result.wasSuccessful())
        self.write(True)
        sys.exit(code)


def restart():
    """A long run: the older part is thrown away. The new part begins with the calls that are open now."""
    global older
    older = dict(known)
    known.clear()
    chain, c = [], cur
    while c is not None and c.id:
        chain.append(c)
        c = c.up
    frames, f = [], getframe()
    while f is not None:
        if f.f_code.co_filename in codes and f.f_code.co_name not in ('<listcomp>', '<genexpr>', '<setcomp>', '<dictcomp>', '<lambda>'):
            frames.append(f)
        f = f.f_back
    out.insert(0, 'R\n')
    diary.lost = True
    known_frames = len(frames) == len(chain)                  # if not, we would mix them up. Then we wait until the values are read
    for c in reversed(chain):
        out.append('e%d\t%d\t0\n' % (c.id, c.site))
        f = frames.pop() if frames and known_frames else None
        if f is not None:
            mine = f.f_code.co_varnames + f.f_code.co_cellvars
            for name, x in list(f.f_locals.items()):
                if (f.f_code.co_name == '<module>' or name in mine) and not name.startswith('_cj_') and not (name.startswith('__') and name.endswith('__')):
                    w = val(x)
                    if w[0] not in 'km':
                        out.append('N%s\t%s\n' % (name, w))


# ---------------------------------------------------------------- the beginning and the end

def finish(*_):
    if diary and diary.on:
        diary.flush()


def stopped(*_):                                              # the tool stops the program, because it takes too long
    if diary.on:
        out.append('!\n')
        diary.flush()
    try:
        sys.__stdout__ and sys.stdout.flush()
    except Exception:
        pass
    os._exit(134)


def clean(tb):                                                # nobody wants to see our own lines in an error message
    while tb is not None and tb.tb_frame.f_code.co_filename == HERE:
        tb = tb.tb_next
    t = tb
    while t is not None and t.tb_next is not None:
        if t.tb_next.tb_frame.f_code.co_filename == HERE:
            t.tb_next = t.tb_next.tb_next
        else:
            t = t.tb_next
    return tb


def start():
    global diary, out, root, cache, only, foreign, FEW
    folder, root, target = sys.argv[1], os.path.abspath(sys.argv[2]), sys.argv[3]
    diary = Diary(folder)
    out = diary.out
    if os.path.exists(os.path.join(folder, 'run.only')):
        with open(os.path.join(folder, 'run.only'), encoding='utf-8') as f:
            only = f.read()
    runs = os.path.dirname(os.path.abspath(folder))
    cache = os.path.join(os.path.dirname(runs), 'cache', 'python') if os.path.basename(runs) == 'runs' else ''
    FEW = (lambda x: (lambda y: sys.getrefcount(y))(x))([])   # as in: program -> h_r(x) -> fresh(x)
    for name, f in list(globals().items()):
        if name.startswith('h_'):
            setattr(builtins, '_cj_' + name[2:], f)
    builtins._cj_slice = slice
    sys.setrecursionlimit(sys.getrecursionlimit() + 12)       # our own calls need a little room
    for name, kind, how in (('stdout', Out, 'strict'), ('stderr', Err, 'backslashreplace')):
        old = getattr(sys, name)
        if old is not None:
            new = kind(old.buffer, encoding=old.encoding, errors=old.errors or how, line_buffering=True)
            old.flush()
            setattr(sys, name, new)
            setattr(sys, '__' + name + '__', new)
            keep.append(old)
    import atexit
    atexit.register(finish)
    real = os._exit
    os._exit = lambda n: (finish(), real(n))
    pid = os.getpid()

    def child():                                              # a copy of the program: it goes on without a diary
        diary.on = False
        del out[:]
    if hasattr(os, 'register_at_fork'):
        os.register_at_fork(before=finish, after_in_child=child)
    signal.signal(signal.SIGABRT, stopped)
    install()
    old_hook = threading.excepthook

    def in_thread(a):                                         # an exception that ended a thread. The program goes on
        if a.exc_value is not None and not isinstance(a.exc_value, SystemExit):
            add('Y%d\n' % thrown(a.exc_value))
        old_hook(a)
    threading.excepthook = in_thread
    watch(folder)
    if target == '-m':
        name = sys.argv[4]
        sys.argv[:] = sys.argv[4:]
        sys.path[0] = os.getcwd()
        spec = importlib.util.find_spec(name)
        if spec is not None and spec.submodule_search_locations is not None:
            name, spec = name + '.__main__', importlib.util.find_spec(name + '.__main__')
        if spec is None:
            sys.exit('No module named ' + name)
        file, package = spec.origin, name.rpartition('.')[0]
        sys.argv[0] = file
    else:
        file, package, spec = os.path.abspath(target), None, None
        sys.argv[:] = sys.argv[3:]
        sys.path[0] = os.path.dirname(file)
    step_aside(sys.path[0])
    module = types.ModuleType('__main__')
    sys.modules['__main__'] = module
    d = module.__dict__
    d.update(__file__=file, __package__=package, __spec__=spec, __builtins__=builtins, __cached__=None)
    with open(file, 'rb') as f:
        data = f.read()
    code, foreign = 0, target == '-m' and not is_ours(file)   # python3 -m pytest: the program is a library, and it starts our functions
    try:
        body, k = (compile(data, file, 'exec', dont_inherit=True), 0) if foreign else change(data, file)
    except SyntaxError as e:
        with open(os.path.join(folder, 'run.syntax'), 'w', encoding='utf-8') as f:
            f.write(text([e.filename or file, e.lineno or 1, e.msg, e.text or '', type(e).__name__]))
        sys.excepthook(type(e), e, None)
        diary.flush()
        real(1)
    c = top if foreign else h_in(k, ())
    leave = (lambda x: None) if foreign else h_out
    try:
        if foreign and name == 'pytest.__main__':
            start_pytest(sys.argv[1:])
        exec(body, d)
        c.done = True
        leave(c)
        add('.\t0\n')
    except SystemExit as e:
        if not foreign:
            thrown(e)
        leave(c)
        n = e.code
        add('.\t%d\n' % (0 if n is None else n if isinstance(n, int) else 1))
        raise
    except BaseException as e:
        thrown(e)
        add('X%d\n' % errors[-1][0])
        leave(c)
        x, done = e, set()
        while x is not None and id(x) not in done:
            done.add(id(x))
            x.__traceback__ = clean(x.__traceback__)
            x = x.__cause__ or x.__context__
        diary.flush()
        diary.on = False
        sys.excepthook(type(e), e, e.__traceback__)
        code = 1
    if code:
        sys.exit(code)


def step_aside(folder):
    """The project can have its own random.py or json.py. What we loaded for ourselves must not hide them."""
    for name in set(sys.modules) - AT_START:
        first = name.split('.')[0]
        if first != '__main__' and (os.path.exists(os.path.join(folder, first + '.py')) or os.path.exists(os.path.join(folder, first, '__init__.py'))):
            del sys.modules[name]


def watch(folder):
    """Does the program change something outside, like a file? Then nobody may run it a second time without asking."""
    done = []

    def seen_(what, args):
        if done or not_program == ident() or not (what in CHANGES or (what == 'open' and (isinstance(args[1], str) and any(c in args[1] for c in 'wax+') or args[1] is None and isinstance(args[2], int) and args[2] & (os.O_WRONLY | os.O_RDWR)))):
            return
        if what in ('open', 'os.rename') and (str(args[0]).startswith(folder) or args[0] in ('/dev/null', os.devnull)):      # our own diary
            return
        done.append(1)
        try:
            real_open(os.path.join(folder, 'run.touched'), 'w').close()
        except OSError:
            pass
    real_open = open
    if hasattr(sys, 'addaudithook'):
        sys.addaudithook(seen_)


CHANGES = {'os.remove', 'os.rename', 'os.rmdir', 'os.mkdir', 'os.truncate', 'os.link', 'os.symlink', 'os.chmod', 'shutil.rmtree', 'shutil.move', 'subprocess.Popen', 'os.system', 'os.posix_spawn', 'os.exec', 'socket.connect', 'socket.bind', 'sqlite3.connect', 'smtplib.send', 'os.kill'}
keep = []
if __name__ == '__main__':
    if sys.argv[1] == '--first':
        Look(sys.argv[2]).start(sys.argv[4], sys.argv[5:])
    start()
