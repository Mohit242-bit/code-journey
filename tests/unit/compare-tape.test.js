'use strict';
// Compare for Python, JavaScript and Java: two inputs, an older version from git, an older run. Healthy programs have no difference.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { write } = require('../helpers/try');
const { compare } = require('../../engine/compare');
const { savedRuns } = require('../../engine/session');
const { LANGUAGES } = require('../../engine/tape/languages');

const has = Object.fromEntries(Object.values(LANGUAGES).map(l => [l.id, !!l.find('/')])), skip = (...l) => (l.every(x => has[x]) ? false : 'this language is not on this computer');
const git = (cwd, ...words) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...words], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } });
const commit = cwd => { git(cwd, 'init', '-q'); git(cwd, 'add', '-A'); git(cwd, 'commit', '-qm', 'works'); };
const change = (cwd, file, from, to) => { const f = path.join(cwd, file), t = fs.readFileSync(f, 'utf8'); assert.ok(t.includes(from)); fs.writeFileSync(f, t.replace(from, to)); };
const first = r => r.list[r.first];

const SHOP = `import sys


class Basket:
    def __init__(self):
        self.items = []

    def add(self, name, price):
        self.items.append((name, price))

    def total(self):
        total = 0
        for name, price in self.items:
            total += price
        return total


basket = Basket()
for word in sys.argv[1:]:
    name, price = word.split('=')
    basket.add(name, float(price))
print('total', basket.total())
`;
test('Python: it worked before my change', { skip: skip('python') }, async () => {
  const cwd = write({ 'shop.py': SHOP }); commit(cwd);
  let { result: r } = await compare({ mode: 'before', targets: ['shop.py'], args: ['tea=8', 'cup=3'], cwd });
  assert.equal(r.list.length, 0); assert.equal(r.output.same, true);
  change(cwd, 'shop.py', 'total += price', 'total = price');
  const state = git(cwd, 'status', '--porcelain');
  r = (await compare({ mode: 'before', targets: ['shop.py'], args: ['tea=8', 'cup=3'], cwd })).result;
  assert.equal(first(r).at.line, 14); assert.equal(first(r).changed, true); assert.deepEqual([first(r).a.value, first(r).b.value], ['11.0', '3.0']);
  assert.deepEqual([r.output.a, r.output.b], ['total 11.0', 'total 3.0']); assert.equal(git(cwd, 'status', '--porcelain'), state);
});
test('Python: a value that is empty for one input, and a saved run', { skip: skip('python') }, async () => {
  const cwd = write({ 'p.py': "import sys\n\nprices = {'tea': 3, 'cup': 5}\n\n\ndef price(name):\n    found = prices.get(name)\n    return found\n\n\nprint(price(sys.argv[1]) * 2)\n" });
  const { result: r } = await compare({ mode: 'inputs', targets: ['p.py'], cwd, good: ['tea'], bad: ['gum'] });
  assert.equal(first(r).at.line, 7); assert.deepEqual([first(r).a.value, first(r).b.value], ['3', 'None']); assert.deepEqual(r.cards.map(c => c.status), ['ok', 'crash']);
  const run = savedRuns(cwd)[1];
  change(cwd, 'p.py', "'tea': 3", "'tea': 4");
  const { result: s } = await compare({ mode: 'run', run });
  assert.equal(first(s).at.line, 3); assert.equal(first(s).changed, true);
});
test('Python: every run has other memory addresses and another order in a set. That is no difference', { skip: skip('python') }, async () => {
  const cwd = write({ 'a.py': "class A:\n    pass\n\n\ndef many(**more):\n    return len(more)\n\n\nkinds = {int, str, float, A, list}\nplace = id(A())\nn = 0\nfor k in kinds:\n    n += many(a=1, b=k)\nprint(n, 'x' if place else 'y')\n" }); commit(cwd);
  const { result: r } = await compare({ mode: 'before', targets: ['a.py'], cwd });
  assert.deepEqual(r.list.map(d => d.at), []);
});
test('Python: the older version uses its own files, also when the package is installed as a link', { skip: skip('python') }, async () => {
  const cwd = write({ 'src/shop/__init__.py': '', 'src/shop/tax.py': 'def tax(x):\n    return x * 2\n', 'scripts/main.py': 'from shop.tax import tax\n\nprint(tax(4))\n', 'pyproject.toml': '[project]\nname = "shop"\n', '.gitignore': '.venv\n' });
  const real = LANGUAGES.python.find('/').program, version = execFileSync(real, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' }).trim(), site = path.join(cwd, '.venv/lib/python' + version + '/site-packages');
  execFileSync(real, ['-m', 'venv', '--without-pip', path.join(cwd, '.venv')]);
  fs.writeFileSync(path.join(site, 'shop.pth'), path.join(cwd, 'src') + '\n');       // this is what "pip install -e ." does
  commit(cwd); change(cwd, 'src/shop/tax.py', 'x * 2', 'x * 3');
  const { result: r } = await compare({ mode: 'before', targets: ['scripts/main.py'], cwd });
  assert.equal(first(r).at.file, 'src/shop/tax.py'); assert.equal(first(r).at.line, 2); assert.deepEqual([r.output.a, r.output.b], ['8', '12']);
});

test('JavaScript: sort() calls our function many times, and a statement with many lines', { skip: skip('javascript') }, async () => {
  const cwd = write({ 'a.js': "const list = ['1.10', '1.9', '1.2'];\nfunction order(a, b) {\n  const x = a.split('.'), y = b.split('.');\n  return Number(x[1]) - Number(y[1]);\n}\nfunction text(l) {\n  return [\n    'first',\n    l[0],\n    l.length + 1,\n  ].join(' ');\n}\nconsole.log(text(list.sort(order)));\n" }); commit(cwd);
  change(cwd, 'a.js', 'l.length + 1', 'l.length + 2');
  let { result: r } = await compare({ mode: 'before', targets: ['a.js'], cwd });
  assert.equal(first(r).at.line, 10); assert.equal(first(r).at.text, 'l.length + 2,');
  change(cwd, 'a.js', 'l.length + 2', 'l.length + 1'); change(cwd, 'a.js', 'Number(x[1]) - Number(y[1])', 'x[1] < y[1] ? -1 : 1');
  r = (await compare({ mode: 'before', targets: ['a.js'], cwd })).result;
  assert.equal(first(r).at.line, 4);
});
test('JavaScript: the older version gets the installed packages, but a package of this project must be the older one', { skip: skip('javascript') }, async () => {
  const cwd = write({ 'package.json': '{"name":"all","workspaces":["packages/*"]}', '.gitignore': 'node_modules\n', 'main.js': "const twice = require('twice'), { price } = require('@shop/price');\nconsole.log(twice(price('tea')));\n",
    'packages/price/package.json': '{"name":"@shop/price","main":"index.js"}', 'packages/price/index.js': "exports.price = name => name.length;\n", 'node_modules/twice/index.js': 'module.exports = x => x * 2;\n', 'node_modules/@shop/.keep': '' });
  fs.symlinkSync(path.join(cwd, 'packages/price'), path.join(cwd, 'node_modules/@shop/price'));
  commit(cwd); change(cwd, 'packages/price/index.js', 'name.length', 'name.length + 1');
  const { result: r } = await compare({ mode: 'before', targets: ['main.js'], cwd });
  assert.deepEqual([r.output.a, r.output.b], ['6', '8']); assert.equal(first(r).at.file, 'packages/price/index.js');
});
test('JavaScript: a generator that is never finished does not hide what comes later', { skip: skip('javascript') }, async () => {
  const cwd = write({ 'g.js': 'function* numbers() { let n = 0; while (true) yield n++; }\nconst g = numbers();\ng.next();\nlet sum = g.next().value;\nsum += 5;\nconsole.log(sum);\n' }); commit(cwd); change(cwd, 'g.js', 'sum += 5', 'sum += 6');
  const { result: r } = await compare({ mode: 'before', targets: ['g.js'], cwd });
  assert.equal(first(r).at.line, 5); assert.deepEqual([first(r).a.value, first(r).b.value], ['6', '7']);
});

test('Java: two inputs, and an older version', { skip: skip('java') }, async () => {
  const cwd = write({ 'Order.java': 'import java.util.*;\n\npublic class Order {\n    static Map<String, Integer> stock = new HashMap<>();\n\n    static int left(String name, int wanted) {\n        Integer have = stock.get(name);\n        return have - wanted;\n    }\n\n    public static void main(String[] args) {\n        stock.put("tea", 5);\n        System.out.println(left(args[0], 1));\n    }\n}\n' }); commit(cwd);
  const { result: r } = await compare({ mode: 'inputs', targets: ['Order.java'], cwd, good: ['tea'], bad: ['gum'] });
  assert.equal(first(r).at.line, 7); assert.deepEqual([first(r).a.value, first(r).b.value], ['5', 'null']);
  change(cwd, 'Order.java', 'have - wanted', 'have + wanted');
  const { result: s } = await compare({ mode: 'before', targets: ['Order.java'], args: ['tea'], cwd });
  assert.equal(first(s).at.line, 8); assert.deepEqual([s.output.a, s.output.b], ['4', '6']);
});
