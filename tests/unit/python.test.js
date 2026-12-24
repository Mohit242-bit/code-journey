'use strict';
// Python: the story, the data, the questions of the screen, the card, and all ways in which a run can end.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tell } = require('../helpers/tape');
const { write } = require('../helpers/try');
const { follow } = require('../../engine/session');
const { Data } = require('../../engine/tape/data');

const SHOP = `import math
class Shop:
    def __init__(self, name):
        self.name = name
        self.items = []

    def add(self, what, price=2):
        self.items.append((what, price))
        return len(self.items)

shop = Shop("Bio")
for w in ["tea", "jam"]:
    n = shop.add(w)
prices = {w: p for w, p in shop.items}
prices["tea"] += 1
while n > 0:
    n -= 1
try:
    prices["rice"]
except KeyError as e:
    print("no", e)
print(math.sqrt(16), prices)
`;

test('every line is told in simple words', async () => {
  const { all, card } = await tell(SHOP);
  assert.equal(card.status, 'ok', card.why);
  for (const line of ['11: It calls Shop.__init__ with name = "Bio".', '4: self.name is now "Bio".', '12: The loop goes through ["tea", "jam"]. Round 1 of 2 begins: w = "tea".', '8: self.items gets ("jam", 2) at the end. Now it has 2 things.', '13: Shop.add gave back 2. n changes from 1 to 2.', '14: prices is now {"tea": 2, "jam": 2}.', '15: prices["tea"] changes from 2 to 3.', '16: Is n > 0 true? 1 > 0: yes, round 2 of 2 begins.', '17: n changes from 1 to 1 - 1 = 0.', '19: The exception KeyError is thrown: \'rice\'. It is caught in line 20.']) assert.ok(all.includes(line), `${line}\n---\n${all}`);
});

test('the data beside the code: variables, tables, objects with arrows', async () => {
  const { data, lines } = await tell(`class Node:
    def __init__(self, value, next=None):
        self.value = value
        self.next = next

head = Node(1, Node(2))
grid = [[1, 2], [3, 4]]
grid[1][0] = 9
ages = {"Ann": 30}
print(head.next.value)
`), d = data(-1), f = d.frames[0], grid = f.arrays.find(a => a.names[0] === 'grid'), ages = f.arrays.find(a => a.names[0] === 'ages');
  assert.deepEqual(grid.table.rows.map(r => r.map(c => c.text)), [['1', '2'], ['9', '4']]);
  assert.deepEqual(ages.table.rows.map(r => r.map(c => c.text)), [['"Ann"', '30']]);
  assert.equal(d.things.list.length, 2); assert.equal(d.things.list[0].links[0].to, d.things.list[1].id); assert.equal(d.things.list[1].links[0].to, 0);
  assert.match(lines.join('\n'), /^8: grid\[1\]\[0\] changes from 3 to 9\./m);
});

test('the questions of the screen: who, history, rounds, find, time, labels', async () => {
  const { v, data, steps } = await tell(SHOP), n = steps - 1, row = data(n).frames[0].rows.find(r => r.name === 'n');
  const who = v.ask('who', { addr: row.addr, size: 1, n }), past = v.ask('history', { addr: row.addr, size: 1, n }), found = v.ask('find', { text: 'add' });
  assert.ok(JSON.stringify(who).includes('"line":17')); assert.ok(JSON.stringify(past).includes('2 - 1') || JSON.stringify(past).includes('"0"'), JSON.stringify(past).slice(0, 300));
  assert.ok(found && JSON.stringify(found).includes('Shop.add'));
  assert.ok(JSON.stringify(v.ask('rounds', { id: 0 })).includes('jam'));
  assert.ok(v.ask('time', { width: 200 }));
});

test('a value that came a long way is followed back to its line', async () => {
  const { card } = await tell({ 'main.py': 'from shop import total\nPRICES = [3, 4, None, 5]\nprint(total(PRICES))\n', 'shop.py': 'def total(prices):\n    s = 0\n    for p in prices:\n        s += p\n    return s\n' });
  assert.equal(card.status, 'crash'); assert.equal(path.basename(card.stopped.file), 'shop.py'); assert.equal(card.stopped.line, 4);
  assert.equal(card.born.line, 2); assert.equal(path.basename(card.born.file), 'main.py'); assert.match(card.why, /p is None/); assert.ok(card.help);
});

test('lines stay right in a run that is longer than the diary', async () => {
  const { card, r } = await tell('def f(k=3):\n    n = 0\n    while n < 60000:\n        n += 1\n    return n // (k - 3)\n\n\nprint(f())\n', { events: 60000, seconds: 20 });
  assert.equal(card.status, 'crash', card.why); assert.equal(card.stopped.line, 5); assert.match(card.why, /divided by zero/); assert.ok(r.journey.rec.lost);
  assert.ok(!card.chain.some(c => c.line > 8));
});

test('all ways to end', async () => {
  const list = await Promise.all([
    tell('n = 1\nwhile n > 0:\n    n = n + 1 if n < 5 else 5\n', { seconds: 2 }), tell('import time\nprint("a")\ntime.sleep(60)\n', { seconds: 2 }), tell('import sys\nprint("x")\nsys.exit(3)\n'), tell('def f(:\n    pass\n'), tell('def f(n):\n    return f(n + 1)\n\nf(0)\n'), tell('raise SystemExit("bad file")\n'), tell('x = 5\nassert x < 3, "too big"\n'),
  ]), [endless, sleeps, exits, broken, deep, said, check] = list.map(x => x.card);
  assert.equal(endless.status, 'never_ends'); assert.equal(endless.born.line, 2); assert.match(JSON.stringify(endless.bad), /the same/);
  assert.equal(sleeps.status, 'still_waits'); assert.equal(sleeps.stopped.line, 3);
  assert.equal(exits.status, 'stopped_itself'); assert.match(exits.why, /number 3/);
  assert.equal(broken.status, 'build_failed'); assert.equal(broken.stopped.line, 1);
  assert.equal(deep.status, 'crash'); assert.match(deep.why, /calls itself/); assert.equal(deep.born.line, 2);
  assert.match(said.why, /bad file/); assert.equal(check.status, 'stopped_itself'); assert.match(check.why, /x < 3/);
});

test('a program that waits for input is not called endless', async () => {
  const folder = write({ 'main.py': 'name = input("Who? ")\nprint(name)\n' }), { PassThrough } = require('stream');
  const s = new PassThrough(), r = await follow({ targets: ['main.py'], cwd: folder, seconds: 2, stream: s, onStart: stop => setTimeout(stop, 2500) });
  assert.equal(r.card.status, 'waits_for_input'); s.destroy();
});

test('memory without an end is stopped', async () => {
  const { card } = await tell('x = []\nwhile True:\n    x.append("a" * 5000000)\n', { seconds: 20, memory: 300 });
  assert.equal(card.status, 'too_much_memory', card.why); assert.ok(card.stopped.line >= 2);
});

test('passwords are hidden, and HTML stays text', async () => {
  const { data, all } = await tell('password = "hunter2"\nuser = {"token": "abc123def456ghi", "name": "<b>x</b>"}\nprint(len(password))\n'), t = JSON.stringify(data(-1));
  assert.ok(!t.includes('hunter2') && !t.includes('abc123'), t); assert.ok(!all.includes('hunter2') && !all.includes('abc123'), all); assert.ok(t.includes('<b>x</b>'));
});

test('the recorder leaves nothing in the project and shows normal error messages', async () => {
  const { folder, r } = await tell({ 'main.py': 'import helper\nhelper.go(0)\n', 'helper.py': 'def go(n):\n    return 1 / n\n' });
  assert.deepEqual(fs.readdirSync(folder).sort(), ['.journey', 'helper.py', 'main.py']);
  assert.ok(!r.result.stderr.includes('record.py') && !r.result.stderr.includes('_cj_'), r.result.stderr); assert.match(r.result.stderr, /line 2, in go/);
});

test('a project with a module that has the name of a library module', async () => {
  const { card, r } = await tell({ 'main.py': 'import random, tokenize\nprint(random.pick(), tokenize.NAME)\n', 'random.py': 'def pick():\n    return 4\n', 'tokenize.py': 'NAME = "mine"\n' });
  assert.equal(card.status, 'ok', card.why + r.result.stderr); assert.equal(r.result.stdout, '4 mine\n');
});

test('the command: python3 main.py, a module with -m, and --expect', () => {
  const folder = write({ 'pkg/__init__.py': '', 'pkg/__main__.py': 'import sys\nfrom .calc import add\nprint(add(1, int(sys.argv[1])))\n', 'pkg/calc.py': 'def add(a, b):\n    return a - b\n', 'main.py': 'import sys\nprint(sys.argv[1:])\n' });
  const cj = (...a) => spawnSync(process.execPath, [path.join(__dirname, '../../cli/cj.js'), 'run', ...a], { cwd: folder, encoding: 'utf8', input: '' });
  const one = cj('--json', 'python3', 'main.py', 'a', 'b'), two = cj('--json', '--expect', '3', 'python3', '-m', 'pkg', '2');
  assert.equal(JSON.parse(one.stdout).status, 'ok', one.stderr); assert.deepEqual(JSON.parse(one.stdout).input, ['a', 'b']);
  const card = JSON.parse(two.stdout); assert.equal(card.status, 'wrong_output'); assert.equal(card.born.line, 2); assert.match(card.born.file, /calc\.py$/);
});

test('the page colours Python: words, comments, and texts over many lines', () => {
  const vm = require('vm'), box = { document: {}, Node: class {} };
  vm.createContext(box); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../viewer/dom.js'), 'utf8') + '\nglobalThis.cutLine = cutLine; globalThis.lookOf = lookOf; globalThis.comments = comments;', box);
  const cut = (file, t, open = '') => { const out = []; box.cutLine(t, box.lookOf(file), open, (c, x) => out.push(c && `${c}:${x}`)); return out.filter(Boolean).join(' '); };
  assert.equal(cut('a.py', 'def f(x): return "#" # note'), 'k:def f:f id:x k:return s:"#" c:# note');
  assert.deepEqual([...box.comments(['x = """a', 'if b', '""" + "c"', 'y'], box.lookOf('a.py')).keys()], [1, 2]);
  assert.equal(cut('a.py', '""" + größe', '"""'), 's:""" id:größe'); assert.equal(cut('a.c', '#include <a.h> // x'), 'c:#include id:a id:h c:// x');
  assert.equal(cut('a.js', 'x = /a"b/.test(`c`)'), 'id:x s:/a"b/ f:test s:`c`'); assert.equal(cut('a.js', 'a / b / c'), 'id:a id:b id:c');
});

test('a generator that is used by another generator: every call hangs on the function that really called it', async () => {
  const cwd = write({ 'g.py': "def clean(word):\n    return word.strip()\n\n\ndef words(text):\n    for w in text.split(','):\n        yield clean(w)\n\n\ndef pairs(source):\n    for w in source:\n        yield w, len(w)\n\n\ndef longest(text):\n    source = words(text)\n    best = ('', 0)\n    for w, n in pairs(source):\n        if n > best[1]:\n            best = (clean(w), n)\n    return best\n\n\nprint(longest('tea , bread, gum'))\n" });
  const { journey: j } = await follow({ targets: ['g.py'], args: [], cwd, input: '', deep: false }), up = c => (j.calls[c.parent] || {}).fn;
  assert.deepEqual(j.calls.filter(c => c.fn === 'clean').map(up), ['words', 'longest', 'words', 'longest', 'words']);
  assert.equal(j.calls.filter(c => c.parent >= 0 && j.calls[c.parent].end >= 0 && j.calls[c.parent].end < c.at).length, 0);
});

test('a list is changed by append(), and the new value comes from a function of ours: append() did it, nobody else', async () => {
  const { card } = await tell({ 'main.py': `def price(n):
    m = n * 2
    return m


prices = []
for n in [3, 0]:
    prices.append(100 + price(n) - 100)
print(5 / prices[1])
` });
  assert.equal(card.chain.some(x => /cannot see/.test(x.why)), false, JSON.stringify(card.chain));
  assert.deepEqual(card.chain.map(x => x.line).slice(0, 1), [8]);
});
test('a value that an inner function wrote is followed into this inner function', async () => {
  const { card } = await tell({ 'main.py': `def outer():
    rest = 5

    def use(n):
        nonlocal rest
        left = rest - n
        rest = left

    use(5)
    return 10 / rest


outer()
` });
  assert.ok(card.chain.some(x => x.line === 6), JSON.stringify(card.chain.map(x => [x.line, x.why])));
});

test('fields of objects in many files keep their names, with changed code that is new and with kept code', async () => {
  // Every file counts its places from 1. The files begin at different places, so in some of them a wrong name would stand at the place of a right one
  const files = { 'main.py': '' }, right = [];
  for (let n = 0; n < 6; n++) {
    const lines = Array.from({ length: 24 }, (_, i) => [i % 3 ? 'left' : 'right', n * 100 + i]);
    files[`m${n}.py`] = `${'x = 0\n'.repeat(n)}class A:\n    def go(self):\n${lines.map(([name, v]) => `        self.${name} = ${v}\n`).join('')}`;
    files['main.py'] = `import m${n}\n${files['main.py']}m${n}.A().go()\n`;
  }
  for (let n = 0; n < 6; n++) for (let i = 0; i < 24; i++) right.push(`${i % 3 ? 'left' : 'right'}=i${n * 100 + i}`);
  const cwd = write(files);
  for (const time of ['new', 'kept']) {
    const r = await follow({ targets: ['main.py'], cwd }), t = r.journey.tape, got = [];
    for (let e = 0; e < t.n; e++) if (t.op[e] === 14) got.push(`${t.keyAt(e)}=${t.valueAt(e)}`);
    assert.deepEqual(got, right, time);
  }
});

test('a new dictionary at the place of an old one: the old content is not shown, also not inside another dictionary', async () => {
  // Python gives new things the memory of old ones. show() is called by code that has no file, so we see its dictionaries only when they arrive
  const cwd = write({ 'main.py': `def show(**more):
    return len(more)

def old(n):
    d = {"row": n, "size": 2}
    return len(d)

template = compile("show(inner={}, pair={'new': 1})", "template", "exec")
for i in range(30):
    old(i)
    exec(template)
` });
  const r = await follow({ targets: ['main.py'], cwd }), p = r.journey, d = new Data(p, p.lang);
  const seen = p.calls.filter(c => c.fn === 'show').map(c => { const more = p.varAt(c, 'more', p.n); return d.text(p.raw(more.val), p.stepOf.indexOf(c.last + 1), '', 200); });       // at the end of the call
  assert.equal(seen.length, 30);
  assert.deepEqual([...new Set(seen)], ['{"inner": {}, "pair": {"new": 1}}']);
});
