# compare.py PROGRAM GOOD.rec BAD.rec : two runs of the same program. Where do they take a different way for the first time?
import os, struct, subprocess, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')); from read import tool
EDGE, ENTER, LEAVE = 3, 4, 5
def decisions(path):
    d = open(path, 'rb'); head = struct.unpack_from('<6Q', d.read(4096)); raw = d.read(24 * min(head[2], head[1]))
    return [((h & 0xffffffffffff) - head[3] - 1, h >> 48 & 15) for h, _, _ in struct.iter_unpack('<3Q', raw) if h >> 48 & 15 in (EDGE, ENTER, LEAVE)]
exe, good, bad = sys.argv[1:4]; t = time.time(); g, b = decisions(good), decisions(bad)
i = next((i for i, (x, y) in enumerate(zip(g, b)) if x != y), None); ms = 1000 * (time.time() - t)
if i is None: sys.exit('Both runs take the same way. Only the values are different.')
q = [g[i - 1][0], g[i][0], b[i][0]]
r = subprocess.run([tool('llvm-symbolizer'), '--obj=' + exe, '--basenames', '--output-style=GNU'], input='\n'.join(map(hex, q)), capture_output=True, text=True).stdout.split('\n')
print(f'  {len(g)} decisions in the good run, {len(b)} in the bad run, the same until number {i}. Compared in {ms:.0f} ms')
print(f'  last common place {r[0]} {r[1]}, then the good run goes to {r[3]} and the bad run to {r[5]}')
