# pack.py : puts the recordings from demo/ into the page screen.html and writes mockups/one-screen.html (one file, works without a server)
import json, os
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '../../../mockups/one-screen.html')
page = open(HERE + '/screen.html').read(); assert page.count('/*DATA*/') == 1
runs = {k: json.load(open(f'{HERE}/demo/{k}.json')) for k in ('sort', 'tree', 'bill', 'big')}
big = runs['big']; number = {}                                  # only some calls of the big run are in the file: give the frames their new call numbers
for step in big['steps']:
    if step.get('fr'): number[big['pool'][step['fr'][-1]][0]] = step['c']
for i in {i for step in big['steps'] for i in step.get('fr', [])}: big['pool'][i][0] = number.get(big['pool'][i][0], -1)
big['cmp'] = dict(good='pune', f='part.c', l=5)                 # from tests/big/compare.py
data = 'window.D={' + ','.join(f'{k}:' + json.dumps(v, separators=(',', ':'), ensure_ascii=False) for k, v in runs.items()) + '}'
note = '// Real recordings of real runs, made with the test recorder in prototype/\n'
out = page.replace('/*DATA*/', note + data.replace('</', '<\\/'))
open(OUT, 'w').write(out); print(f'{len(out) // 1024} KB written to mockups/one-screen.html')
