#!/usr/bin/env python3
"""read.py EXE RECORDING [--err FILE] [--expect TEXT] [--json OUT]
Turns one recording into steps, loops, calls, values and a bug card. Test code, not the product. No AI: only rules."""
import argparse, json, os, re, shutil, struct, subprocess, sys
from collections import defaultdict
os.environ['DEBUGINFOD_URLS'] = ''                               # Ubuntu sets this to a server on the internet. We must never ask it: private, and 10 seconds instead of 0.05

def tool(name):                                                  # llvm-symbolizer or llvm-symbolizer-18: Linux systems put the version into the name
    return next((t for t in [name] + [f'{name}-{v}' for v in range(30, 13, -1)] if shutil.which(t)), name)

LOAD, STORE, EDGE, ENTER, LEAVE, ALLOC, FREE, PRINT, COPY, FROM = range(1, 11)

class Types:                                                     # what the compiler wrote about names and types
    def __init__(s, exe):
        txt = subprocess.run([tool('llvm-dwarfdump'), '--debug-info', exe], capture_output=True, text=True, timeout=40).stdout
        s.die = {}; stack = []; cur = None; s.fn = {}; s.glob = {}
        for l in txt.split('\n'):
            m = re.match(r'(0x[0-9a-f]+):(\s+)(DW_TAG_\w+|NULL)', l)
            if m:
                d = len(m[2]); stack = [x for x in stack if x[0] < d]
                if m[3] == 'NULL': cur = None; continue
                cur = dict(off=int(m[1], 16), tag=m[3][7:], kids=[], up=stack[-1][1] if stack else None); s.die[cur['off']] = cur
                if stack: stack[-1][1]['kids'].append(cur)
                stack.append((d, cur)); continue
            m = re.match(r'\s+\[(0x[0-9a-f]+), (0x[0-9a-f]+)\)', l)
            if m and cur: cur.setdefault('rng', []).append((int(m[1], 16), int(m[2], 16))); continue
            m = re.match(r'\s+DW_AT_(\w+)\s+\((.*)\)\s*$', l)
            if m and cur: cur[m[1]] = m[2]
        for x in s.die.values():
            cu = x
            while cu['up']: cu = cu['up']
            if cu.get('name', '').endswith('rec.c"'): continue
            if x['tag'] == 'subprogram' and 'low_pc' in x: s.fn[int(x['low_pc'], 16)] = x
            if x['tag'] == 'variable' and 'DW_OP_addr ' in x.get('location', '') and x.get('name'): s.glob[int(re.search(r'DW_OP_addr (0x[0-9a-f]+)', x['location'])[1], 16)] = x
    def name(s, d): return (d.get('name') or '').strip('"')
    def ref(s, d): m = re.match(r'(0x[0-9a-f]+)', d.get('type', '')); return s.strip(int(m[1], 16)) if m else None
    def strip(s, o):
        d = s.die.get(o)
        while d and d['tag'] in ('typedef', 'const_type', 'volatile_type', 'restrict_type', 'atomic_type'):
            m = re.match(r'(0x[0-9a-f]+)', d.get('type', '')); d = s.die.get(int(m[1], 16)) if m else None
        return d
    def size(s, t):
        if not t: return 1
        if t['tag'] == 'pointer_type': return 8
        if t['tag'] == 'array_type': n = 1; [n := n * c for c in s.dims(t)]; return n * s.size(s.ref(t))
        return int(t.get('byte_size', '1'), 0)
    def dims(s, t):
        return [int(k['count'], 0) if 'count' in k else int(k['upper_bound'], 0) + 1 if re.match(r'\d|0x', k.get('upper_bound', '')) else 0 for k in t['kids'] if k['tag'] == 'subrange_type']
    def label(s, t):
        if not t: return 'void'
        if t['tag'] == 'pointer_type': return s.label(s.ref(t)) + ' *'
        return s.name(t) or t['tag'].replace('_type', '').replace('structure', 'struct')
    def vars(s, f):                                              # parameters and local variables of a function
        out = []
        def walk(d, lo, hi):
            for k in d['kids']:
                if k['tag'] in ('formal_parameter', 'variable') and k.get('name'): out.append((s.name(k), k, k['tag'] == 'formal_parameter', lo, hi))
                elif k['tag'] == 'lexical_block': walk(k, int(k['low_pc'], 16) if 'low_pc' in k else min((x[0] for x in k.get('rng', [])), default=lo), int(k['high_pc'], 16) if 'high_pc' in k else max((x[1] for x in k.get('rng', [])), default=hi))
        walk(f, int(f['low_pc'], 16), int(f['high_pc'], 16)); return out

class Memory:                                                    # the memory of the program at one moment, rebuilt from the writes
    def __init__(s): s.b = {}; s.img = []; s.lo = s.hi = 0                        # img = starting content of the program (big pieces)
    def at(s, a):
        if a in s.b: return s.b[a]                               # a number, or None = "not set yet"
        for q, d in s.img:
            if q <= a < q + len(d): return d[a - q]
        return 0 if s.lo <= a < s.hi else -1                     # globals without a starting value are 0. -1 = "I do not know"
    def write(s, a, data):
        for i, c in enumerate(data): s.b[a + i] = c
    def forget(s, a, n):
        for i in range(a, a + min(n, 1 << 16)): s.b[i] = None
    def read(s, a, n): v = [s.at(a + i) for i in range(n)]; return None if None in v or -1 in v else bytes(v)
    def never_set(s, a, n): return any(s.at(a + i) is None for i in range(n))

def target(f, l, c, k):                                          # which name did a library call fill? strcpy(it->name, ..) -> it->name
    t = src(f, l); m = re.match(r'(\w+)\s*\((.*)', t[max(0, c - 1):])
    if not m: return name_at(f, l, c)
    if m[1] in ('malloc', 'calloc', 'realloc'): return ''
    args = []; d = 0; cur = ''
    for ch in m[2]:
        if ch in '([{': d += 1
        if ch in ')]}': d -= 1
        if d < 0: break
        if ch == ',' and d == 0: args.append(cur); cur = ''
        else: cur += ch
    args.append(cur); i = 1 if m[1] in ('read', 'recv') else (k + 1 if m[1] == 'scanf' else k + 2 if m[1] in ('sscanf', 'fscanf') else 0)
    return args[i].strip().lstrip('&') if i < len(args) else ''
SRC = {}
def src(f, l):
    if f not in SRC:
        try: SRC[f] = open(f, errors='replace').read().split('\n')
        except OSError: SRC[f] = []
    return SRC[f][l - 1] if 0 < l <= len(SRC[f]) else ''
PATH = r'[A-Za-z_]\w*(?:\s*(?:->|\.)\s*[A-Za-z_]\w*|\[[^\[\]]*\])*'
def name_at(f, l, c):                                            # the name in the source at this line and column, for example p->price
    t = src(f, l)
    if c < 1 or c > len(t): return ''
    m = re.match(PATH, t[c - 1:]); n = m[0] if m else ''
    if n:
        b = re.search(PATH + r'\s*(?:->|\.)\s*$', t[:c - 1]); n = (b[0] + re.match(r'\w+(?:\[[^\[\]]*\])*', n)[0]) if b else n
        if not b and re.match(r'\w+\s*(->|\.)', n): n = re.match(r'\w+', n)[0]     # a load at the start of a path reads the first name
        return n
    m = re.match(r'(?:\+\+|--)\s*(' + PATH + ')', t[c - 1:])
    if m: return m[1]
    m = re.search(r'(\*?\s*' + PATH + r')\s*$', t[:c - 1]); return m[1].strip() if m else ''

class Run:
    def __init__(s, exe, rec):
        s.exe = exe; s.t = Types(exe); d = open(rec, 'rb'); h = d.read(4096)
        magic, s.cap, s.n, s.base, s.threads, argc = struct.unpack_from('<6Q', h); d.seek(4096); raw = d.read(24 * min(s.n, s.cap)); s.first = max(0, s.n - s.cap)
        ev = list(struct.iter_unpack('<3Q', raw))
        if s.first: k = s.n & (s.cap - 1); ev = ev[k:] + ev[:k]
        s.ev = [(x[0] >> 48 & 15, 1 << (x[0] >> 52 & 7), (x[0] & 0xffffffffffff) - s.base - 1 if x[0] & 0xffffffffffff else 0, x[1], x[2], x[0] >> 55) for x in ev]
        s.far = {}; s.pseudo = {}                                 # far: places that were written before the window, and by which line
        if os.path.exists(rec + '.writers'): s.far = {a: (h & 0xffffffffffff) - s.base - 1 for a, h, w in struct.iter_unpack('<3Q', open(rec + '.writers', 'rb').read()) if h & 0xffffffffffff}
        s.blob = open(rec + '.blob', 'rb').read(); pcs = sorted({e[2] for e in s.ev if 0 < e[2] < 1 << 40} | {p for p in s.far.values() if 0 < p < 1 << 40})
        out = subprocess.run([tool('llvm-symbolizer'), '--obj=' + exe, '--output-style=GNU', '--functions=linkage', '--no-inlines'], input='\n'.join(map(hex, pcs)), capture_output=True, text=True, timeout=40).stdout.split('\n')
        s.loc = {}
        for i, p in enumerate(pcs):
            m = re.match(r'(.*):(\d+)(?::(\d+))?', out[2 * i + 1]); f = m[1] if m else '?'
            s.loc[p] = (out[2 * i], f, int(m[2]) if m else 0, 0)
        out = subprocess.run([tool('llvm-symbolizer'), '--obj=' + exe, '--output-style=LLVM', '--functions=none', '--no-inlines'], input='\n'.join(map(hex, pcs)), capture_output=True, text=True, timeout=40).stdout.split('\n')
        for p, l in zip(pcs, [x for x in out if x]):
            m = re.match(r'(.*):(\d+):(\d+)$', l)
            if m: s.loc[p] = (s.loc[p][0], m[1], int(m[2]), int(m[3]))
        s.walk()
    def own(s, f): return os.path.isabs(f) and os.path.exists(f) and not f.startswith('/usr') and os.path.basename(f) != 'rec.c'
    def data(s, v): return s.blob[v >> 20:(v >> 20) + (v & 0xfffff)]
    def walk(s):                                                 # one pass over all events: calls, steps, loops, memory
        s.calls = []; s.steps = []; s.loops = []; s.writes = defaultdict(list); s.call_of = [None] * len(s.ev); s.blocks = {}; s.unset = []; s.out = []; s.bylib = {}
        mem = s.mem = Memory(); stack = []; e = open(s.exe, 'rb').read(8192); po, = struct.unpack_from('<Q', e, 32); pn, = struct.unpack_from('<H', e, 56)
        mem.lo = s.base; mem.hi = s.base + max(struct.unpack_from('<Q', e, po + 56 * q + 16)[0] + struct.unpack_from('<Q', e, po + 56 * q + 40)[0] for q in range(pn) if struct.unpack_from('<I', e, po + 56 * q)[0] == 1); s.places = {}; relo = s.base
        for i, (k, size, pc, a, v, th) in enumerate(s.ev):
            fn, f, l, c = s.loc.get(pc, ('?', '?', 0, 0))
            if th and k not in (STORE, COPY, ALLOC, FREE): continue                  # first version: steps of the main thread only
            if k == EDGE and i + 1 < len(s.ev) and s.ev[i + 1][0] == ENTER and s.loc.get(s.ev[i + 1][2], ('',))[0] == fn: continue      # the first block of a function is reported just before its "begin"
            if k == FROM: s.call_of[i] = stack[-1]['id'] if stack else None; continue
            if k in (ENTER, LEAVE): s.take(stack)
            if k == ENTER:
                call = dict(id=len(s.calls), fn=fn, file=f, line=l, parent=stack[-1]['id'] if stack else None, at=i, end=None, rbp=v, site=len(s.steps) - 1, cur=None, seen=[], loops=[], places={}, names=set(), die=s.t.fn.get(a - s.base))
                if call['die']:
                    for n, d, par, lo, hi in s.t.vars(call['die']):
                        if not par and 'external' not in d: call['names'].add(n)
                        m = re.match(r'DW_OP_fbreg ([-+]?\d+)$', d.get('location', '')); t = s.t.ref(d)
                        if m: p = v + int(m[1]); call['places'][n, lo] = (p, t, d, par, lo, hi); mem.forget(p, s.t.size(t))
                s.calls.append(call); stack.append(call); s.call_of[i] = call['id']; continue
            while len(stack) > 1 and k != ALLOC and stack[-1]['fn'] != fn and any(x['fn'] == fn for x in stack) and k not in (PRINT, FREE): stack.pop()['end'] = i       # longjmp or a missing end
            if not stack and k in (LOAD, STORE, EDGE) and s.own(f):                     # the beginning of the run is gone (old events were overwritten)
                s.calls.append(dict(id=len(s.calls), fn=fn, file=f, line=l, parent=None, at=i, end=None, rbp=0, site=-1, cur=None, seen=[], loops=[], places={}, names=set(), die=None, cut=True)); stack.append(s.calls[-1])
            cur = stack[-1] if stack else None
            if not th: s.call_of[i] = cur['id'] if cur else None
            if k == LEAVE:
                if cur: cur['end'] = i; cur['last'] = len(s.steps) - 1; stack.pop(); (stack and stack[-1].__setitem__('back', cur['id']))
                continue
            if k == ALLOC: s.blocks[a] = dict(size=v, at=i, freed=None, line=(f, l)); mem.forget(a, v); continue
            if k == FREE:
                if a in s.blocks: s.blocks[a]['freed'] = i
                if cur and cur['cur'] is not None: s.steps[cur['cur']]['free'] = a
                continue
            if k == COPY:
                data = s.data(v)
                if pc == 0 and len(data) > 4000: mem.img.append((a, data)); continue
                if not (cur and s.own(f)): mem.write(a, data)
                s.writes['c'].append((i, a, len(data)))
            if not cur or not (s.own(f) or l == 0): continue
            if l == 0: l = cur['line']; f = cur['file']
            if th: s.writes[a].append(i); mem.write(a, struct.pack('<Q', v)[:min(size, 8)]); continue
            head = None
            if k == EDGE:                                        # a small block of code begins. Seen before in this call = a loop goes round
                q = next((q for q, x in enumerate(cur['seen']) if x['pc'] == pc), None)
                if q is not None: head = cur['seen'][q]; cur['seen'] = cur['seen'][:q + 1]
                else: cur['seen'].append(dict(pc=pc, step=None, loop=None))
            new = cur['cur'] is None or s.steps[cur['cur']]['line'] != l or head or ('back' in cur and k in (STORE, PRINT, COPY))
            if new:
                s.take(stack)
                s.steps.append(dict(call=cur['id'], file=f, line=l, ev=i, set=[], out='', back=cur.pop('back', None), depth=len(stack), free=None, reads=[])); cur['cur'] = len(s.steps) - 1
                if len(s.steps) <= 4000 or (s.only and fn in s.only): s.steps[-1]['snap'] = None
            st = s.steps[cur['cur']]
            if k == EDGE and cur['seen'][-1]['step'] is None: cur['seen'][-1]['step'] = cur['cur']
            if head:
                lp = head['loop']
                if not lp: lp = head['loop'] = dict(id=len(s.loops), call=cur['id'], file=f, line=l, rounds=[head['step']]); s.loops.append(lp); cur['loops'].append(lp)
                lp['rounds'].append(cur['cur'])
            if k == LOAD:
                st['reads'].append((name_at(f, l, c), v, size))
                nm = name_at(f, l, c); known = any(p <= a < p + max(1, s.t.size(t)) for p, t, *_ in cur['places'].values()) or any(q <= a < q + x['size'] for q, x in s.blocks.items())
                direct = bool(re.fullmatch(r'\w+(\s*\.\s*\w+)*', nm)) and re.match(r'\w+', nm)[0] in cur['names']      # a local variable of this function, read by its own name
                empty = mem.never_set(a, min(size, 8)) or (not s.first and mem.at(a) == -1 and not known and direct); lib = s.filled(cur, a, nm) if empty else None
                if lib: s.bylib[lib[0]] = lib[1]; s.writes[a].append(lib[0]); mem.write(a, struct.pack('<Q', v)[:min(size, 8)])
                elif empty: s.unset.append((i, a)); mem.write(a, struct.pack('<Q', v)[:min(size, 8)])
                else:
                    if mem.read(a, min(size, 8)) != struct.pack('<Q', v)[:min(size, 8)]: st.setdefault('unseen', []).append(a); mem.write(a, struct.pack('<Q', v)[:min(size, 8)])      # somebody wrote here without telling us
            if k == STORE:
                old = mem.read(a, min(size, 8)); mem.write(a, struct.pack('<Q', v)[:min(size, 8)]); s.writes[a].append(i); st['set'].append((name_at(f, l, c) if c else '', a, size, i, old))
            if k == COPY: mem.write(a, s.data(v)); st['set'].append((target(f, l, c, sum(1 for x in st['set'] if x[4] == 'lib')) if c else '', a, v & 0xfffff, i, 'lib'))
            if k == PRINT: st['out'] += s.blob[a:a + v].decode(errors='replace'); s.out.append((i, s.blob[a:a + v].decode(errors='replace')))
            s.pc = pc; s.lastfile = f
        s.take(stack)
        s.stack = stack
    want = False; pc = 0; only = None
    def filled(s, cur, a, name):                                       # was this variable given to a library function? fstat(fd, &st) fills st, but nobody tells us
        nm = next(((n, t) for (n, lo), (p, t, *_) in cur['places'].items() if p <= a < p + max(1, s.t.size(t))), None)
        if not nm:
            if not re.fullmatch(r'\w+(\s*\.\s*\w+)*', name): return None
            nm = (re.match(r'\w+', name)[0], None)
        own = {q.split('.')[0] for q in (s.t.name(d) for d in s.t.fn.values())}; pat = re.compile((r'(?<![\w.>])' if nm[1] and nm[1]['tag'] == 'array_type' else r'&\s*') + re.escape(nm[0]) + r'\b'); done = set()
        for x in reversed(s.steps):
            if x['call'] != cur['id'] or x['line'] in done: continue
            done.add(x['line']); t = src(x['file'], x['line'])
            for m in pat.finditer(t):
                d = 0; q = m.start() - 1
                while q >= 0 and not (t[q] == '(' and d == 0): d += (t[q] == ')') - (t[q] == '('); q -= 1
                f = re.search(r'(\w+)\s*$', t[:max(q, 0)])
                if f and f[1] not in own and f[1] not in ('if', 'while', 'for', 'switch', 'return', 'sizeof'): return x['ev'], f[1]
        return None
    def take(s, stack):                                          # keep a picture of the data for the step that has just ended
        if s.want and s.steps and stack and (not s.only or stack[-1]['fn'] in s.only) and s.steps[-1].get('snap', 1) is None and s.steps[-1]['call'] == stack[-1]['id']: s.steps[-1]['snap'] = s.snap(stack, s.pc)
    # ---------- values for the screen ----------
    def dec(s, t, a, heap, depth=0):
        T = s.t
        if not t: return None
        tag = t['tag']; n = T.size(t)
        if tag == 'array_type':
            dims = T.dims(t); el = T.ref(t); cnt = dims[0] if dims else 0; inner = n // cnt if cnt else 0
            if T.size(el) == 1 and len(dims) == 1 and 'char' in T.label(el): return s.text(a, cnt)
            if len(dims) > 1: sub = dict(t, kids=[k for k in t['kids'] if k['tag'] == 'subrange_type'][1:]); return {'a': [s.dec(sub, a + j * inner, heap, depth + 1) for j in range(min(cnt, 40))], 'n': cnt}
            return {'a': [s.dec(el, a + j * inner, heap, depth + 1) for j in range(min(cnt, 60))], 'n': cnt, 'at': a}
        if tag in ('structure_type', 'union_type', 'class_type'):
            return {'s': T.name(t), 'f': [[T.name(k), s.dec(T.ref(k), a + int(k.get('data_member_location', '0'), 0), heap, depth + 1), int(k.get('data_member_location', '0'), 0), T.size(T.ref(k))] for k in t['kids'] if k['tag'] == 'member']}
        b = s.mem.read(a, n)
        if b is None: return None                                # not set yet
        if tag == 'pointer_type':
            p = int.from_bytes(b, 'little'); el = T.ref(t)
            if p and heap is not None: s.follow(p, el, heap)
            return {'p': p}
        enc = t.get('encoding', ''); 
        if 'float' in enc: return round(struct.unpack('<d' if n == 8 else '<f', b)[0], 6) if n in (4, 8) else '?'
        v = int.from_bytes(b, 'little', signed='signed' in enc and 'unsigned' not in enc)
        if tag == 'enumeration_type': return next((T.name(k) for k in t['kids'] if int(k.get('const_value', '-1'), 0) == v), v)
        if 'char' in enc and n == 1 and 32 <= v < 127: return "'%c'" % v
        return v
    def text(s, a, n):
        out = b''
        for i in range(n):
            c = s.mem.at(a + i)
            if c is None or c < 0: return None if i == 0 else {'t': out.decode(errors='replace'), 'open': 1}
            if c == 0: return {'t': out.decode(errors='replace')}
            out += bytes([c])
        return {'t': out.decode(errors='replace'), 'open': 1}
    def follow(s, p, el, heap):
        if len(heap) > 80 or p in heap: return
        b = next(((q, x) for q, x in s.blocks.items() if q <= p < q + max(x['size'], 1)), None)
        if b:
            q, x = b
            if q in heap: return
            z = max(1, s.t.size(el)); cnt = x['size'] // z; heap[q] = o = {'freed': 1} if x['freed'] is not None else {}
            if el and el['tag'] == 'base_type' and z == 1: o['v'] = s.text(q, x['size'])
            elif cnt > 1: o['v'] = {'a': [s.dec(el, q + j * z, heap) for j in range(min(cnt, 60))], 'n': cnt, 'at': q}
            else: o['v'] = s.dec(el, q, heap)
        elif el and el['tag'] == 'base_type' and s.t.size(el) == 1 and (s.mem.at(p) or -1) >= 0: heap[p] = {'v': s.text(p, 200), 'fixed': 1}
    def snap(s, stack, pc):
        heap = {}; frames = []
        for fr in stack:
            vs = []; at = pc if fr is stack[-1] else None; names = {}
            for (n, lo), (p, t, d, par, lo, hi) in fr['places'].items():
                if at is not None and not lo <= at < hi: continue
                vs.append([n, s.dec(t, p, heap), p, s.t.size(t), 1 if par else 0])
            frames.append([fr['id'], vs])
        gl = [[s.t.name(d), s.dec(s.t.ref(d), a + s.base, heap), a + s.base, s.t.size(s.t.ref(d)), 2] for a, d in s.t.glob.items()]
        return dict(frames=frames, glob=gl, heap=heap)
    # ---------- the bug card: walk back through the recording, no second run ----------
    def last_write(s, a, before):
        w = [i for i in s.writes.get(a, []) if i < before]; best = w[-1] if w else -1
        for i, p, n in s.writes['c']:
            if best < i < before and p <= a < p + n: best = i
        return best
    def where(s, i): fn, f, l, c = s.loc.get(s.ev[i][2], ('?', '?', 0, 0)); cl = s.call_of[i]; return (fn, f, l or (s.calls[cl]['line'] if cl is not None else 0), c)
    def loads(s, i, c=None):                                     # what did this statement read? (events before i, in the same call; c = look in this call)
        if i in s.pseudo: return []
        out = []; ret = None; j = i - 1; line = s.where(i)[2] if c is None else 0
        if c is None: c = s.call_of[i]
        else:
            q = j
            while q >= 0 and not (s.call_of[q] == c and s.ev[q][0] == LOAD): q -= 1
            line = s.where(q)[2] if q >= 0 else line
        while j >= 0:
            k = s.ev[j][0]
            if s.call_of[j] != c:
                if s.call_of[j] is not None and s.calls[s.call_of[j]]['parent'] == c and k == LEAVE and ret is None: ret = s.call_of[j]; j = s.calls[ret]['at'] - 1; out.append(('call', ret)); continue
                j -= 1; continue
            if k in (STORE, ENTER): break
            if k == LOAD:
                if s.where(j)[2] != line: break
                out.append(('load', j))
            j -= 1
        return out
    def why(s, a, before, depth=0):
        """Follow one value back while it is only COPIED. Stop where it was MADE. Gives a list of (event, reason, made_here)."""
        if depth > 40: return []
        w = s.last_write(a, before); b = next((x for q, x in s.blocks.items() if q <= a < q + max(x['size'], 1) and x['at'] < before), None)
        if b and w < b['at']: return [(b['at'], 'never set', True)]      # this memory was given, but nobody ever wrote here
        if w < 0 and a in s.far:                                 # not in the window: ask the last-writer table
            w = len(s.ev); s.ev.append((STORE, 0, s.far[a], a, 0, 0)); s.call_of.append(None); s.pseudo[w] = True
        if w < 0: return []
        if w in s.pseudo: return [(w, 'set here, long before the end', True)]
        if w in s.bylib: return [(w, 'filled by ' + s.bylib[w] + '()', True)]
        k, size, pc, wa, v, th = s.ev[w]; fn, f, l, c = s.where(w)
        if pc == 0: return [(w, 'outside', True)]
        if k == COPY:
            if s.ev[w - 1][0] == FROM: more = s.why(s.ev[w - 1][3] + a - wa, w - 1, depth + 1); return [(w, 'copied', not more)] + more
            return [(w, 'library', True)]
        call = s.calls[s.call_of[w]] if s.call_of[w] is not None else None
        if s.loc.get(pc, (0, 0, 0, 0))[2] == 0 or (call and c == 0):                 # the value was given by the caller
            up = s.loads(call['at'], call['parent']) if call and call['parent'] is not None else []; site = next((x[1] for x in up if x[0] == 'load'), call['at'] if call else w)
            idx = [e for e in range(call['at'], w + 1) if s.ev[e][0] == STORE and s.call_of[e] == call['id']].index(w) if call else 0
            same = [x[1] for x in reversed(up) if x[0] == 'load' and s.ev[x[1]][4] == v]
            here = (site, 'given', not same)
            if not same: return [here] if call and call['parent'] is not None else [(w, 'outside', True)]
            args = [x[1] for x in reversed(up) if x[0] == 'load']; j = args[idx] if idx < len(args) and args[idx] in same and len(args) == len([1 for e in range(call['at'], call['at'] + 40) if e < len(s.ev) and s.ev[e][0] == STORE and s.call_of[e] == call['id'] and s.where(e)[3] == 0]) else same[-1]
            return [here] + s.why(s.ev[j][3], j, depth + 1)
        ins = [x for x in s.loads(w) if not (x[0] == 'load' and s.where(x[1])[2] == l and s.where(x[1])[3] < c)]      # leave out the left side: in a->b = c, reading a is not where the value came from
        rhs = re.sub(r'\[[^\[\]]*\]|->', ' ', s.rhs(f, l, c)); math = re.search(r'[-+*/%^~?|]|<<|>>|&\s*\w+\s*[-+*/]', re.sub(r'\([^()]*\)', ' ', re.sub(r'\([^()]*\)', ' ', rhs)).strip().lstrip('*&-'))
        if re.search(r'(\+\+|--|[-+*/%&|^]=)', src(f, l)[max(0, c - 1):c + 2]): math = True
        lib = s.library(rhs, call)
        if ins and ins[0][0] == 'call' and lib: return [(w, f'given back by the library function {lib}()', True)]      # our function was only its helper (bsearch, qsort)
        if ins and ins[0][0] == 'call' and not math:
            return [(w, 'returned', False)] + s.returned(ins[0][1], w, size, v, depth)
        if ins and not math and ins[0][0] == 'load' and s.ev[ins[0][1]][4] == v: return [(w, 'copied', False)] + s.why(s.ev[ins[0][1]][3], ins[0][1], depth + 1)
        if math and v == 0:                                      # 0 came out of a calculation: go on with the part that is 0
            for kind, x in ins:
                if kind == 'call' and '*' in rhs: return [(w, 'made', False)] + s.returned(x, w, size, 0, depth + 1)
                if kind == 'load' and s.ev[x][4] == 0 and s.where(x)[2] == l: return [(w, 'made', False)] + (s.why(s.ev[x][3], x, depth + 1) or [(x, 'made', True)])
        return [(w, 'made', True)]
    def library(s, rhs, call):                                   # does this line call a function that is not ours? own functions and function pointers do not count
        own = {s.t.name(d) for d in s.t.fn.values()} | {s.t.name(d) for d in s.t.glob.values()} | ({n for n, *_ in s.t.vars(call['die'])} if call and call['die'] else set())
        names = [n for n in re.findall(r'(\w+)\s*\(', rhs) if n not in ('sizeof', 'if', 'return')]; return names[0] if names and not any(n in own for n in names) else None
    def returned(s, cid, w, size, v, depth=0):                   # the value came out of a function: go on at its last return
        cal = s.calls[cid]; j = (cal['end'] or w) - 1
        while j > cal['at'] and not (s.call_of[j] == cid and s.ev[j][0] in (LOAD, EDGE, STORE)): j -= 1
        cut = (1 << 8 * size) - 1 if size < 8 else ~0
        if s.ev[j][0] == LOAD and (v is None or s.ev[j][4] & cut == v) and not s.rmath(j): return s.why(s.ev[j][3], j, depth + 1) or [(j, 'made', True)]
        if v == 0 or v is None:                                  # for example: return n * fact(n - 1), and fact gave 0
            kids = [c['id'] for c in s.calls[cid + 1:] if c['parent'] == cid and (c['end'] or 0) <= (cal['end'] or w)]
            if kids and re.search(r'\breturn\b.*\*', src(*s.where(j)[1:3])): return [(j, 'made', False)] + s.returned(kids[-1], w, size, v, depth + 1)
        return [(j, 'made', True)]
    def parts(s, i):                                             # what was this value made from? one step only
        out = []; fn, f, l, c = s.where(i); e = i
        if i not in s.pseudo and s.ev[i][0] == LOAD:             # an argument that is calculated in the call: take everything read on this line until the call begins
            while e + 1 < len(s.ev) and s.ev[e + 1][0] == LOAD and s.call_of[e + 1] == s.call_of[i] and s.where(e + 1)[2] == l: e += 1
            e += 1
        ld = [x for kind, x in s.loads(e, s.call_of[i] if e != i else None) if kind == 'load' and s.where(x)[2] == l]
        for x in s.operands(ld):
            w = s.last_write(s.ev[x][3], x); q = None
            if w >= 0 and s.ev[w][2]: q = s.where(w)
            elif w < 0 and s.ev[x][3] in s.far: q = s.loc.get(s.far[s.ev[x][3]])
            if q and q[2]: out.append(((os.path.basename(q[1]), q[2]), 'made from ' + name_at(f, l, s.where(x)[3]), False))
        return [x for x in {x[0]: x for x in reversed(out)}.values() if x[0][1] != l][::-1][:4]
    def ours(s, a):                                              # does this address belong to the program itself, and not to the C library or to the recorder?
        if not hasattr(s, 'touched'): s.touched = {e[3] >> 16 for e in s.ev if e[0] in (STORE, COPY)}
        if s.mem.lo <= a < s.mem.hi or (a >> 44 == 7 and a >> 16 in s.touched): return True
        return any(q <= a < q + x['size'] and s.own(x['line'][0]) for q, x in s.blocks.items())
    def operands(s, ld):                                         # which values does a line really use? first those, then the pointers that lead to them
        ev = s.ev; ld = list({ev[x][3]: x for x in sorted(ld)}.values()); via = {x for x in ld for y in ld if x != y and ev[x][1] == 8 and ev[x][4] and ev[x][4] <= ev[y][3] < ev[x][4] + 65536}
        ld.sort(reverse=True); return [x for x in ld if x not in via] + [x for x in ld if x in via]
    def decided(s, i):                                           # which check or loop decided that this line runs?
        cl = s.call_of[i]; fn, f, l, c = s.where(i); out = []; t = src(f, l); me = len(t) - len(t.lstrip()); L = l
        for k in range(l - 1, max(0, l - 80), -1):
            x = src(f, k); ind = len(x) - len(x.lstrip())
            if x.strip() and ind < me and not re.match(r'\s*[{}#]', x):
                if re.match(r'\s*(?:\}\s*)?(?:else\s+)?(?:if|while|for|switch|else)\b', x): out.append(k); break
                if ind == 0: break
                me = ind
        done = [x for x in s.loops if x['call'] == cl and s.steps[x['rounds'][-1]]['ev'] < i and x['line'] != l and (x['line'] not in out)]
        if done and not out: out.append(done[-1]['line'])
        return [((os.path.basename(f), k), 'decided', False) for k in out]
    def rmath(s, j): fn, f, l, c = s.where(j); t = src(f, l); m = re.search(r'\breturn\b(.*)', t); return bool(m and re.search(r'[-+*/%^~?|]|<<|>>', re.sub(r'->|\([^()]*\)|\[[^\[\]]*\]', ' ', m[1])))
    def rhs(s, f, l, c): t = src(f, l); r = t[max(0, c - 1):]; m = re.search(r'(?<![=<>!])=(?!=)(.*)', r); r = m[1] if m else r; return re.split(r';|,(?![^()]*\))', r)[0]
def base(p): return os.path.basename(p)
SMALL = re.compile(r'applying (?:zero|non-zero) offset|pointer index expression|misaligned address|null pointer passed as argument|left shift of')      # forbidden, but often harmless: a note, not the failure
def card(r, err, expect, code, got):
    """The bug card. Returns dict(status, stopped, why, bad, born, chain)."""
    e = err; ubs = list(re.finditer(r'(\S+?):(\d+):\d+: runtime error: (.*)', e)); ub = next((m for m in ubs if not SMALL.search(m[3])), None); asan = re.search(r'ERROR: AddressSanitizer: (.*)', e); ev = r.ev
    frames = [(m[1], m[2], int(m[3])) for m in re.finditer(r'#\d+ \S+ in (\S+) (\S+?):(\d+)', e.split('freed by')[0].split('previously')[0].split('is located in stack')[0]) if r.own(m[2])]
    last = max((i for i in range(len(ev)) if r.call_of[i] is not None and ev[i][0] in (LOAD, STORE)), default=None); res = dict(status='ok', chain=[], bad=[], born=None); res['notes'] = [[base(m[1]), int(m[2]), m[3]] for m in ubs if SMALL.search(m[3])][:5]
    def loc(i): fn, f, l, c = r.where(i); return (base(f), l)
    def go(a, before): return [(loc(i), why, made) for i, why, made in r.why(a, before)]
    def before_check(i):                                         # the program gave up at event i: what did the check just before it read?
        c = r.call_of[i]; fn, f, l, _ = r.where(i); k = next((x['line'] for x in reversed(r.steps) if x['call'] == c and re.search(r'\b(if|while|for|switch|assert)\b', src(x['file'], x['line']))), None); z = k
        if k:
            t = src(f, k); d = t.count('(') - t.count(')')
            while d > 0 and z < k + 9: z += 1; t = src(f, z); d += t.count('(') - t.count(')')
        ld = []; j = i
        while j >= 0 and len(ld) < 12:
            if r.call_of[j] == c:
                q = r.where(j)[2]
                if ev[j][0] == ENTER: break
                if ev[j][0] not in (LOAD, STORE): j -= 1; continue
                if ev[j][0] == LOAD and (k is None or k <= q <= z): ld.append(j)
                elif ld and k: break
            j -= 1
        return r.operands(ld), (base(f), k) if k else None
    def finish(sus, at, n=2):
        for j in sus[:n]:
            fn, f, l, c = r.where(j); res['bad'].append((name_at(f, l, c), ev[j][4])); ch = go(ev[j][3], j); res['chain'] += ch
            if res['born'] is None and ch: res['born'] = next((x[0] for x in ch if x[2]), ch[-1][0]); w = r.why(ev[j][3], j); q = next((x[0] for x in w if x[2]), w[-1][0]); res['chain'] += r.parts(q) + r.decided(q) + r.parts(j)
        if res['born'] is None: res['born'] = at
        return res
    if ub or asan:
        res['status'] = 'crash'; res['why'] = (ub[3] if ub else asan[1])[:110]; at = (base(ub[1]), int(ub[2])) if ub else (base(frames[0][1]), frames[0][2]) if frames else loc(last); res['stopped'] = at; w = res['why']
        lib = asan and re.search(r'#0 \S+ in (\w+)', e) and not ub and (re.search(r'#0 \S+ in (\w+)', e)[1] in ('strcpy', 'memcpy', '__asan_memcpy', 'strcat', 'strncpy', 'sprintf', 'vsprintf', 'fgets', '__interceptor_strcpy') )
        fr = re.search(r'freed by thread.*?\n(.*?)\n\n', e, re.S); own_free = [(base(m[2]), int(m[3])) for m in re.finditer(r'#\d+ \S+ in (\S+) (\S+?):(\d+)', fr[1]) if r.own(m[2])] if fr else []
        if own_free: res['born'] = own_free[0]; res['chain'] = [(own_free[0], 'freed', True)]; return res
        if 'stack-overflow' in w:
            deep = r.calls[-1]; checks = [x for x in r.steps if x['call'] == deep['parent'] and re.search(r'\bif\b|\?', src(x['file'], x['line']))]; res['born'] = (base(checks[0]['file']), checks[0]['line']) if checks else at; res['bad'] = [(deep['fn'] + '() calls itself', len(r.calls))]; return res
        al = re.search(r'allocated by thread.*?\n(.*?)(?:\n\n|$)', e, re.S); made = [(base(m[2]), int(m[3])) for m in re.finditer(r'#\d+ \S+ in (\S+) (\S+?):(\d+)', al[1]) if r.own(m[2])][:1] if al else []
        room = []
        if 'heap-buffer-overflow' in w:
            reg = re.search(r'(\d+)-byte region \[(0x[0-9a-f]+)', e); b = r.blocks.get(int(reg[2], 16)) if reg else None; x = None
            if b: x = next((j for kind, j in r.loads(b['at']) if kind == 'load' and ev[j][4] in ((0, 1) if b['size'] == 1 else (b['size'],))), None)
            if x is not None:                                    # malloc(size): the size was given by somebody. Go there
                wy = r.why(ev[x][3], x); q = next((y[0] for y in wy if y[2]), None); room = [(loc(y[0]), 'the size came from here' if y[2] else y[1], False) for y in wy] + (r.parts(q) if q is not None else [])
            res['chain'] += [(made[0], 'the memory was made here, too small', False)] * bool(made) + room
        if 'negative-size' in w:
            n = int(re.search(r'size=(-\d+)', w)[1]); q = [j for j in range(last, max(0, last - 12), -1) if ev[j][0] == LOAD and ev[j][4] == n & ((1 << 8 * ev[j][1]) - 1)]; return finish(q[:1], at)
        if lib: res['born'] = next((x[0] for x in room if x[1] == 'the size came from here'), made[0] if made else at); res['chain'].append((at, 'library', True)); return res
        cur = r.call_of[last]; j = last; ld = []
        while j >= 0 and len(ld) < 12:
            if r.call_of[j] == cur:
                if ev[j][0] == ENTER or (ev[j][0] == STORE and j != last) or (ld and r.where(j)[2] != r.where(ld[0])[2]): break
                if ev[j][0] == LOAD: ld.append(j)
            j -= 1
        if 'division' in w: return finish([x for x in ld if ev[x][4] == 0][:1], at)
        if 'null' in w or 'zero page' in e: return finish([x for x in ld if ev[x][4] == 0 and ev[x][1] == 8][:1] or [x for x in ld if ev[x][1] == 8][:1], at)
        if 'integer overflow' in w or 'shift' in w: res['born'] = at; res['chain'] = [(at, 'made', True)]; return res
        m = re.search(r'index (-?\d+)', w)
        if m: n = int(m[1]); return finish([x for x in ld if ev[x][4] == n & ((1 << 8 * ev[x][1]) - 1)][:1], at)
        if 'use-after-return' in w or 'use-after-scope' in w: return finish([x for x in ld if ev[x][1] == 8 and ev[x][4] > 4096][:1], at)
        small = [x for x in ld if ev[x][1] == 4 and x != last]
        if 'overflow' in w or 'SEGV' in w or 'underflow' in w: return finish(small[:1] or [x for x in ld if ev[x][1] == 8][:1], at)
        return finish(ld[:1], at)
    def gave_up():                                               # abort(), assert() or exit(1): the program found the problem itself
        i = max((x['ev'] for x in r.steps[-1:]), default=last); res['stopped'] = (base(r.steps[-1]['file']), r.steps[-1]['line']) if r.steps else None; sus, chk = before_check(i)
        finish(sus, res['stopped'], 3)
        if chk: res['chain'].insert(0, (chk, 'this check failed', False))
        return res
    said = [l for l in e.split('\n') if l.strip() and 'runtime error' not in l and 'SUMMARY' not in l and not re.match(r'\s*#\d+ ', l)]
    if code not in (0, 124) and 0 < code < 126 and said and not (ub or asan) and expect is None: res['status'] = 'gave up'; res['why'] = f'the program said: {said[0].strip()[:90]!r} and ended with code {code}'; return gave_up()
    sig = -code if code < 0 else code - 128 if 128 < code < 160 else 0
    if sig:                                                      # the program stopped itself: look at the check just before
        m = re.search(r"Assertion [`'](.*)' failed", e); res['status'] = 'crash'; res['why'] = f'assert({m[1]}) is not true' if m else 'the program stopped itself with abort()' if sig == 6 else f'stopped by signal {sig}'
        return gave_up()
    if code == 124:                                              # it never ended: which loop goes round, and what does not change?
        res['status'] = 'never ends'; tail = [x for x in r.steps if x['call'] == r.call_of[last]][-60:]; lines = [(base(x['file']), x['line']) for x in tail]
        lp = [x for x in r.loops if x['call'] == r.call_of[last]]; lp = max(lp, key=lambda x: x['rounds'][-1]) if lp else None; res['stopped'] = (base(lp['file']), lp['line']) if lp else lines[-1]
        seen = defaultdict(set)
        for x in tail:
            for n, v, z in x['reads']: seen[n].add(v)
        head = [n for x in tail if lp and x['line'] == lp['line'] for n, v, z in x['reads']]; res['bad'] = [(n, next(iter(seen[n]))) for n in dict.fromkeys(head) if len(seen[n]) == 1]; res['born'] = res['stopped']; res['chain'] = [(x, 'repeats', False) for x in sorted(set(lines))]; return res
    if expect is not None and got.strip() != expect.strip():
        res['status'] = 'wrong output'; G, X = got.split(), expect.split(); k = next((i for i in range(max(len(G), len(X))) if i >= len(G) or i >= len(X) or G[i] != X[i]), 0); bad = G[k] if k < len(G) else ''; res['why'] = f'printed {bad!r}, expected {X[k] if k < len(X) else ""!r}'
        n = 0
        for i, t in r.out:
            c = len(t.split())
            if k < n + c or (i, t) == r.out[-1]:
                res['stopped'] = loc(i); ld = [x[1] for x in r.loads(i) if x[0] == 'load']; num = re.search(r'-?\d+(?:\.\d+)?', bad); hit = []
                for x in ld:
                    v, z = ev[x][4], ev[x][1]; sv = v - (1 << 8 * z) if z < 8 and v >> (8 * z - 1) else v; fl = struct.unpack('<d', struct.pack('<Q', v))[0] if z == 8 else struct.unpack('<f', struct.pack('<I', v & 0xffffffff))[0] if z == 4 else None
                    if num and (str(sv) == num[0] or (fl is not None and '.' in num[0] and abs(fl - float(num[0])) < 10 ** -len(num[0].split('.')[1]))): hit.append(x)
                cs = [x[1] for x in r.loads(i) if x[0] == 'call']
                if not hit and cs:                               # printf("%d", f(x)): the value came straight out of a function
                    ch = r.returned(cs[0], i, 8, None); res['chain'] = [(loc(x[0]), x[1], x[2]) for x in ch] + r.parts(ch[-1][0]) + r.decided(ch[-1][0]); res['born'] = loc(next((x[0] for x in ch if x[2]), ch[-1][0])); res['bad'] = [(r.calls[cs[0]]['fn'] + '()', bad)]; return res
                own = [x for x in ld if not (ev[x][1] == 8 and 0x5000_0000_0000 <= ev[x][4] < 0x8000_0000_0000 and not r.ours(ev[x][4]))]
                if hit or own: return finish(hit[:1] or own[:1], res['stopped'])
                res['chain'] = r.decided(i); res['trail'] = 'lost'; return res       # we do not know which value was wrong. Say so, and only show why this line ran
            n += c
    if r.unset:                                                  # nothing failed, but a value was used before it was set
        i, a = r.unset[0]; fn, f, l, c = r.where(i); res['status'] = 'used before set'; res['stopped'] = loc(i); res['bad'] = [(name_at(f, l, c), ev[i][4])]; b = next(((q, x) for q, x in r.blocks.items() if q <= a < q + x['size']), None)
        cl = r.calls[r.call_of[i]]; nm = re.match(r'\w+', name_at(f, l, c) or '?'); dl = next((int(d.get('decl_line', '0')) for n, d, *_ in (r.t.vars(cl['die']) if cl['die'] else []) if nm and n == nm[0]), 0)
        res['born'] = (base(b[1]['line'][0]), b[1]['line'][1]) if b else (base(f), dl) if dl else loc(i)
    return res
def export(r, c, files):
    """Everything the screen needs, as one JSON object."""
    T = r.t; pool = []; seen = {}
    def put(x):
        k = json.dumps(x, separators=(',', ':'))
        if k not in seen: seen[k] = len(pool); pool.append(x)
        return seen[k]
    def show(t, v, size):                                        # a value from an event, with its type
        if t and t['tag'] == 'pointer_type': return {'p': v}
        enc = (t or {}).get('encoding', 'signed')
        if 'float' in enc: return round(struct.unpack('<d', struct.pack('<Q', v))[0], 6) if size == 8 else round(struct.unpack('<f', struct.pack('<I', v & 0xffffffff))[0], 6)
        v &= (1 << 8 * min(size, 8)) - 1; v = v - (1 << 8 * size) if 'unsigned' not in enc and size < 8 and v >> (8 * size - 1) else v
        return "'%c'" % v if 'char' in enc and 32 <= v < 127 else v
    out = dict(src={base(f): SRC[f] for f in SRC if r.own(f)}, card=c, steps=[], calls=[], loops=[], pool=pool); by = defaultdict(list)
    for i, x in enumerate(r.steps): by[x['call']].append(i)
    for i, s in enumerate(r.steps):
        sn = s.get('snap'); cl = r.calls[s['call']]; first = i == by[s['call']][0]; o = dict(c=s['call'], f=base(s['file']), l=int(cl['die'].get('decl_line', s['line'])) if first and cl['die'] else s['line'], d=s['depth'])
        ch = [[n, sz] for n, a, sz, e, old in s['set']]
        if ch: o['set'] = list(dict.fromkeys(n for n, _ in ch if n)); o['at'] = sorted({a for n, a, sz, e, old in s['set']})
        if s['out']: o['out'] = s['out']
        if s['back'] is not None: o['back'] = s['back']
        if s['free']: o['free'] = s['free']
        o['read'] = [[n, v, z] for n, v, z in dict.fromkeys((n, v, z) for n, v, z in s['reads'] if n)][:8]
        if sn: o['fr'] = [put(x) for x in sn['frames']]; o['gl'] = put(sn['glob']); o['heap'] = {str(k): put(v) for k, v in sn['heap'].items()}
        out['steps'].append(o)
    for k in r.calls:
        die = k['die']; mine = by[k['id']]; args = []; ret = None
        if die and mine and r.steps[mine[0]].get('snap'):
            fr = next((x for x in r.steps[mine[0]]['snap']['frames'] if x[0] == k['id']), None); args = [[v[0], v[1]] for v in fr[1] if v[4] == 1] if fr else []
        if k['end'] is not None:
            nxt = next((e for e in range(k['end'] + 1, min(len(r.ev), k['end'] + 12)) if r.call_of[e] == k['parent'] and r.ev[e][0] in (STORE, EDGE, PRINT)), None); rt = T.ref(die) if die else None
            if rt:
                size = T.size(rt); j = k['end'] - 1
                while j > k['at'] and r.call_of[j] != k['id']: j -= 1
                if r.ev[j][0] == LOAD and r.ev[j][1] == size and not r.rmath(j): ret = show(rt, r.ev[j][4], size)
                elif nxt and r.ev[nxt][0] == STORE and r.ev[nxt][1] == size and not any(r.call_of[e] == k['parent'] and r.ev[e][0] == LOAD for e in range(k['end'], nxt)): ret = show(rt, r.ev[nxt][4], size)
        out['calls'].append(dict(fn=k['fn'], p=k['parent'], f=base(k['file']), l=k['line'], a=mine[0] if mine else None, z=mine[-1] if mine else None, args=args, ret=ret, open=k['end'] is None))
    # steps on a line with only a bracket, where nothing happens, are not interesting
    dull = [x['l'] and re.fullmatch(r'\s*[{}]*;?\s*', (out['src'].get(x['f']) or [''] * x['l'])[x['l'] - 1]) and not any(x.get(q) not in (None, [], '') for q in ('set', 'out', 'back', 'free')) for x in out['steps']]
    for k in out['calls']:
        for q in ('a', 'z'):
            if k[q] is not None: dull[k[q]] = False
    if dull: dull[-1] = False
    new = {}; n = 0
    for i, q in enumerate(dull): new[i] = n; n += not q
    out['steps'] = [x for x, q in zip(out['steps'], dull) if not q]
    for k in out['calls']:
        for q in ('a', 'z'): k[q] = new[k[q]] if k[q] is not None else None
    r.loops = [dict(l, rounds=[new[q] for q in l['rounds']]) for l in r.loops]
    for l in r.loops: out['loops'].append(dict(c=l['call'], f=base(l['file']), l=l['line'], r=l['rounds']))
    return out
if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('exe'); p.add_argument('rec'); p.add_argument('--err'); p.add_argument('--expect'); p.add_argument('--code', type=int, default=0); p.add_argument('--out'); p.add_argument('--json'); a = p.parse_args()
    Run.want = bool(a.json); r = Run(a.exe, a.rec); err = open(a.err, errors='replace').read() if a.err else ''; got = open(a.out, errors='replace').read() if a.out else ''.join(t for _, t in r.out)
    c = card(r, err, a.expect, a.code, got); print(json.dumps(c))
    if a.json: json.dump(export(r, c, None), open(a.json, 'w'), separators=(',', ':'))
