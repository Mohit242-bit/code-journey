# compare.py : runs a program twice and finds the FIRST difference, event by event.
#   old(name)  : the program before a change against the program after it, with the same input   ("what did my change do?")
#   same(name) : one program with a good input against the same program with a bad input
import difflib, os, struct, subprocess, sys, tempfile, time
import real
from real import CASES, SRC, TOP
sys.path.insert(0, TOP); from read import tool
KIND = {1: 'read', 2: 'set', 3: 'decision', 4: 'call', 5: 'return'}
def ptr(v): return 0x5000_0000_0000 <= v < 0x8000_0000_0000                # looks like an address: different in every run, says nothing
def load(rec, exe):
    d = open(rec, 'rb'); h = struct.unpack_from('<6Q', d.read(4096)); n = min(h[2], h[1]); raw = d.read(24 * n); ev = []
    for hd, a, v in struct.iter_unpack('<3Q', raw):
        k = hd >> 48 & 15
        if k in KIND: ev.append(((hd & 0xffffffffffff) - h[3] - 1, k, None if k > 2 else 'address' if ptr(v) else v))
    pcs = sorted({e[0] for e in ev}); q = subprocess.run([tool('llvm-symbolizer'), '--obj=' + exe, '--no-inlines', '--output-style=GNU'], input='\n'.join(map(hex, pcs)), capture_output=True, text=True).stdout.split('\n')
    loc = {p: (q[2 * i], os.path.basename(q[2 * i + 1].split(' (')[0].rsplit(':', 1)[0]), int(q[2 * i + 1].split(' (')[0].rsplit(':', 1)[1].replace('?', '0'))) for i, p in enumerate(pcs)}
    return ev, loc, h[2]
def build(w, name, text, prog):
    os.makedirs(w, exist_ok=True); open(w + SRC[prog], 'w').write(text)
    b = subprocess.run([TOP + 'cj-cc', '-o', w + name, '-I' + real.R + 'inc', w + SRC[prog]], capture_output=True, text=True); assert not b.returncode, b.stderr[:300]
def go(w, exe, args, tag):
    env = dict(os.environ, DEBUGINFOD_URLS='', ASAN_OPTIONS='detect_leaks=0', CJ_FILE=w + tag + '.rec', CJ_EVENTS='1048576', CJ_FIRST='1')
    try: p = subprocess.run([exe] + args, cwd=w, env=env, capture_output=True, timeout=25); return p.stdout.decode(errors='replace')
    except subprocess.TimeoutExpired: return ''
def text(prog, edits):
    t = open(real.R + SRC[prog]).read()
    for a, b, k in edits: t = t.replace(a, b, k)
    return t
def first(A, la, B, lb, m=None):
    m = m or (lambda x: x); key = lambda e, l, f: (l[e[0]][0], f(l[e[0]][2]), e[1], e[2])
    for i, (x, y) in enumerate(zip(A, B)):
        if x[1] in (3,) and y[1] in (3,) and x[0] == y[0]: continue
        if key(x, la, m) != key(y, lb, lambda l: l): return i
    return None if len(A) == len(B) else min(len(A), len(B)) - 1
def old(name):
    prog, edits, cause, which, args, files, expect, note = CASES[name]; w = real.R + 'cmp_' + name + '/'; os.makedirs(w, exist_ok=True); a, b = text(prog, []), text(prog, edits)
    os.chdir(w); real.files_for(files)
    build(w, 'old', a, prog); build(w, 'new', b, prog); go(w, './old', args, 'old'); go(w, './new', args, 'new'); t = time.time()
    A, la, na = load(w + 'old.rec', w + 'old'); B, lb, nb = load(w + 'new.rec', w + 'new'); mp = {}; al, bl = a.split('\n'), b.split('\n')
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, al, bl, autojunk=False).get_opcodes():
        for k in range(i1, i2): mp[k + 1] = (k - i1 + j1 + 1) if tag == 'equal' or k - i1 < j2 - j1 else j1
    lines = [i for i, l in enumerate(bl, 1) if cause in l]; want = lines[which - 1 if which > 0 else which]; i = first(A, la, B, lb, lambda l: mp.get(l, l))
    if i is None: return f'{name:18} no difference in the first {len(A)} events (whole run {na} / {nb})'
    x, y = A[i], B[i]; q = lb[y[0]]
    return f"{name:18} {'RIGHT LINE' if q[2] == want else 'near' if abs(q[2] - want) < 4 else 'other'}  want {want} got {q[2]} in {q[0]}()   event {i} of {nb}:  before {KIND[x[1]]} line {la[x[0]][2]} = {x[2]}, now {KIND[y[1]]} line {q[2]} = {y[2]}   {1000*(time.time()-t):.0f} ms"
def same(name, good):
    prog, edits, cause, which, args, files, expect, note = CASES[name]; w = real.R + 'cmp_' + name + '/'; b = text(prog, edits); bl = b.split('\n'); os.makedirs(w, exist_ok=True); os.chdir(w); real.files_for(files)
    build(w, 'new', b, prog); og = go(w, './new', good, 'good'); ob = go(w, './new', args, 'bad'); A, la, na = load(w + 'good.rec', w + 'new'); B, lb, nb = load(w + 'bad.rec', w + 'new')
    lines = [i for i, l in enumerate(bl, 1) if cause in l]; want = lines[which - 1 if which > 0 else which]
    da, db = [e for e in A if e[1] > 2], [e for e in B if e[1] > 2]; i = next((i for i, (x, y) in enumerate(zip(da, db)) if x[:2] != y[:2]), None)
    if i is None: return f'{name:18} good {good} against bad {args}: exactly the same path, only values are different (want {want})'
    p = la[da[i - 1][0]]; return f'{name:18} good {good} against bad {args}: same until decision {i} of {len(db)}, last common line {p[2]} in {p[0]}(), the good run goes to {la[da[i][0]][2]}, the bad run to {lb[db[i][0]][2]} (want {want})'
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    with tempfile.TemporaryDirectory() as t:
        real.prepare(t)
        with ProcessPoolExecutor(int(os.environ.get('JOBS', '4'))) as ex:               # the eight bugs that the card did not find
            a = [ex.submit(old, n) for n in ['u_prefix_match', 'u_swapped', 'a_forgot_children', 'u3_wrong_index', 'a3_size', 'k3_start_one', 'k3_loop_learn', 'k3_wrong_field']]
            for x in a: print(x.result(), flush=True)
        print(same('u_prefix_match', ['-DFOXBAR', 'in.h'])); print(same('u_swapped', ['-DBAR=2', 'in.h']))
