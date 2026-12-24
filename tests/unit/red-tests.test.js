'use strict';
// A red test is a program too: pytest, unittest and the test runner of Node.js start our functions, catch the error, and we make the card for it. And TypeScript.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { write } = require('../helpers/try');
const { follow } = require('../../engine/session');
const { detect } = require('../../engine/build');
const { compare } = require('../../engine/compare');
const { OP } = require('../../engine/tape/read');
const { LANGUAGES, targetOf } = require('../../engine/tape/languages');

const python = LANGUAGES.python.find('/'), node = LANGUAGES.javascript.find('/'), types = LANGUAGES.javascript.find('/', 'a.ts');
const pytest = python && spawnSync(python.program, ['-c', 'import pytest']).status === 0;
const place = p => p && `${path.basename(p.file)}:${p.line}`;
/** words: what a person types after "cj run" */
async function run(files, words, more = {}) { const cwd = write(files), { targets, args } = targetOf(words.split(' ')); return { cwd, ...(await follow({ targets, args, cwd, input: '', seconds: 20, ...more })) }; }

const CART = `class Cart:
    def __init__(self):
        self.items = []

    def add(self, name, price, count=1):
        self.items.append((name, price, count))

    def total(self):
        total = 0
        for name, price, count in self.items:
            total += price
        return total


def discount(total):
    if total > 100:
        return total * 0.9
    return total


def names(cart, least):
    return [i[0] for i in cart.items if i[1] > least]
`;
const TESTS = `import pytest
from shop.cart import Cart, discount, names


@pytest.fixture
def cart():
    c = Cart()
    c.add("tea", 3, 2)
    return c


@pytest.mark.skip(reason="later")
def test_later():
    assert False


@pytest.mark.xfail
def test_known():
    assert discount(1) == 2


def test_wrong_word():
    with pytest.raises(ValueError):
        int("x")


def test_total(cart):
    cart.add("cup", 10)
    assert cart.total() == 16


@pytest.mark.parametrize("total, right", [(50, 50), (100, 90)])
def test_discount(total, right):
    assert discount(total) == right


def test_names(cart):
    assert len(names(cart, 3)) == 1


def test_crash(cart):
    cart.items = None
    cart.total()
`;
const shop = { 'pyproject.toml': '', 'shop/__init__.py': '', 'shop/cart.py': CART, 'tests/test_cart.py': TESTS };

test('pytest: the first red test, with its name and the way back into the tested code', { skip: !pytest && 'no pytest here' }, async () => {
  const r = await run(shop, 'python3 -m pytest -q');
  assert.equal(r.card.status, 'test_failed'); assert.equal(r.card.test, 'test_total'); assert.equal(r.card.why, 'test_total: the check cart.total() == 16 was not true');
  assert.equal(place(r.card.stopped), 'test_cart.py:29'); assert.equal(place(r.card.born), 'cart.py:11'); assert.deepEqual(r.card.bad.map(b => b.value), ['13']);
  assert.equal(r.result.code, 1); assert.match(r.result.stdout, /1 failed/); assert.match(r.card.help.means, /A test calls your code/);
  assert.deepEqual(fs.readdirSync(r.cwd).sort(), ['.journey', 'pyproject.toml', 'shop', 'tests'], 'pytest may not leave anything in the project'); assert.deepEqual(fs.readdirSync(path.join(r.cwd, 'shop')).sort(), ['__init__.py', 'cart.py']);
});
test('pytest: a file with tests is enough. What the test gives is not suspicious: the check that said no is', { skip: !pytest && 'no pytest here' }, async () => {
  const [a, b, c, d] = await Promise.all(['discount', 'names', 'crash', 'later or known or word'].map(k => run(shop, 'tests/test_cart.py').then(() => 0, () => 0) && follow1(k)));
  async function follow1(k) { const cwd = write(shop); return follow({ targets: ['tests/test_cart.py'], args: ['-k', k], cwd, input: '', seconds: 20 }); }
  assert.equal(a.card.test, 'test_discount[100-90]'); assert.equal(place(a.card.born), 'cart.py:16'); assert.match(a.card.chain.find(x => x.line === 16).why, /this check said no, with total = 100/);
  assert.equal(place(b.card.born), 'cart.py:22');
  assert.equal(c.card.status, 'test_failed'); assert.match(c.card.why, /^test_crash: /); assert.equal(place(c.card.stopped), 'cart.py:10'); assert.equal(place(c.card.born), 'test_cart.py:42');
  assert.equal(d.card.status, 'ok', d.card.why);                // skipped, expected to fail, and an error that the test wants
});
test('unittest: started as a module, as a file, and a part of a test', { skip: !python && 'no Python here' }, async () => {
  const files = { 'pyproject.toml': '', 'shop/__init__.py': '', 'shop/cart.py': CART, 'tests/__init__.py': '', 'tests/test_unit.py': `import unittest
from shop.cart import Cart, discount


class CartTest(unittest.TestCase):
    def setUp(self):
        self.cart = Cart()

    def test_a_wrong_word(self):
        self.assertRaises(ValueError, int, "x")

    def test_b_two(self):
        self.cart.add("tea", 3, 2)
        self.assertEqual(self.cart.total(), 6)


class More(unittest.TestCase):
    def test_parts(self):
        for total, right in [(50, 50), (100, 90)]:
            with self.subTest(total=total):
                self.assertEqual(right, discount(total))


if __name__ == "__main__":
    unittest.main()
` };
  const [a, b, c] = await Promise.all([run(files, 'python3 -m unittest tests.test_unit'), run(files, 'python3 -m unittest tests.test_unit.More'), run(files, 'tests/test_unit.py')]);
  assert.equal(a.card.status, 'test_failed'); assert.equal(a.card.test, 'CartTest.test_b_two'); assert.equal(place(a.card.stopped), 'test_unit.py:14'); assert.equal(place(a.card.born), 'cart.py:11'); assert.match(a.card.why, /3 != 6/);
  assert.equal(b.card.status, 'test_failed'); assert.equal(place(b.card.stopped), 'test_unit.py:21'); assert.equal(place(b.card.born), 'cart.py:16');
  assert.equal(c.card.status, 'test_failed'); assert.match(c.card.test, /test_b_two$/);
});
const BOX = 'RATES = {"normal": 20, "food": 5}\n\n\ndef set_rate(name, rate):\n    RATES[name] = rate\n\n\ndef tax(price, kind="normal"):\n    return price * RATES[kind] // 100\n';
const BOXES = 'import unittest\nimport box\n\n\nclass BoxTest(unittest.TestCase):\n    def test_a_change(self):\n        box.set_rate("normal", 10)\n        self.assertEqual(box.tax(100), 10)\n\n    def test_b_tax(self):\n        self.assertEqual(box.tax(200), 40)\n\n    def test_c_food(self):\n        self.assertEqual(box.tax(200, "food"), 10)\n';
test('a test that is only red after another test: a fact, and the line that changed the setting', { skip: !pytest && 'no pytest here' }, async () => {
  const files = { 'pyproject.toml': '', 'box.py': BOX, 'test_box.py': BOXES }, [a, b] = await Promise.all([run(files, 'pytest'), run(files, 'python3 -m unittest')]);
  for (const r of [a, b]) {
    assert.equal(r.card.status, 'test_failed'); assert.match(r.card.why, /not true.*\(alone, this test is green\)$/); assert.deepEqual(r.card.tests.alone, 'green'); assert.equal(r.card.tests.green, 2); assert.equal(r.card.tests.red.length, 1);
    assert.match(JSON.stringify([r.card.chain, r.card.more]), /box\.py","line":5/); assert.match(r.card.says.join(' '), /2 green, 1 red.*only red after the other tests/);
  }
});
test('many tests: only the red one is recorded. A test that is red only sometimes. Tests that need too long', { skip: !pytest && 'no pytest here' }, async () => {
  const slow = 'def work():\n    n = 0\n    for i in range(300000):\n        n += i % 7\n    return n\n', many = `from slow import work\n\n\n${[1, 2, 3, 4].map(k => `def test_${k}():\n    assert work() == 899997\n\n\n`).join('')}`;
  const [a, b, c] = await Promise.all([
    run({ 'pyproject.toml': '', 'slow.py': slow, 'test_slow.py': `${many}def test_red():\n    assert len([1]) == 2\n`, 'test_other.py': 'def test_ok():\n    assert True\n' }, 'pytest'),
    run({ 'pyproject.toml': '', 'test_mark.py': 'import os\n\n\ndef test_mark():\n    old = os.path.exists("mark")\n    open("mark", "w").close()\n    assert old\n' }, 'pytest'),
    run({ 'pyproject.toml': '', 'slow.py': slow, 'test_slow.py': many }, 'pytest', { seconds: 2 }),
  ]);
  assert.equal(a.card.test, 'test_red'); assert.deepEqual([a.card.tests.green, a.card.tests.red], [5, ['test_slow.py::test_red']]); assert.ok(a.journey.steps.length < 40, `${a.journey.steps.length} steps`);
  assert.equal(b.card.status, 'ok'); assert.equal(b.card.tests.alone, 'changes'); assert.match(b.card.says.join(' '), /red at normal speed, but green when I recorded it/);
  assert.equal(c.card.status, 'too_slow'); assert.match(c.card.why, /^all 4 tests are green/);
});
test('what pytest prints is not the work of a line, but what the test prints is', { skip: !pytest && 'no pytest here' }, async () => {
  const r = await run({ 'pyproject.toml': '', 'test_say.py': 'def test_say(capsys):\n    print("one")\n    assert capsys.readouterr().out == "one\\n"\n\n\ndef test_two():\n    print("two", 2)\n    assert 1 == 2\n' }, 'pytest');
  const all = [...r.journey.tape.op].map((o, e) => (o === OP.P ? r.journey.tape.valueAt(e) : null)).filter(Boolean).join('');
  assert.match(all, /two.*2/); assert.doesNotMatch(all, /FAILURES|=====/); assert.equal(r.card.test, 'test_two');
});
test('Compare with an older version: only the red test, on both sides', { skip: !pytest && 'no pytest here' }, async () => {
  const cwd = write({ 'pyproject.toml': '', 'box.py': BOX, 'test_box.py': 'import box\n\n\ndef test_food():\n    assert box.tax(200, "food") == 10\n\n\ndef test_tax():\n    assert box.tax(200) == 40\n' }), git = (...a) => spawnSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@b', ...a], { cwd });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'one'); fs.writeFileSync(path.join(cwd, 'box.py'), BOX.replace('// 100', '// 101'));
  const { card } = await follow({ targets: ['-m', 'pytest'], args: [], cwd, input: '' });
  assert.deepEqual([card.before.name, card.before.command], ['HEAD', 'cj compare -m pytest'], 'the card says how to compare');
  const { result: r } = await compare({ mode: 'before', targets: ['-m', 'pytest'], cwd });
  assert.equal(r.output.same, true); assert.equal(r.touched, false);
  assert.equal(r.list[r.first].at.file, 'box.py'); assert.equal(r.list[r.first].at.line, 9); assert.equal(r.list[r.first].changed, true); assert.ok(r.steps.every(n => n < 20), String(r.steps));
  fs.appendFileSync(path.join(cwd, 'test_box.py'), '\n\ndef test_new():\n    assert box.tax(1000) == 200\n'); fs.writeFileSync(path.join(cwd, 'box.py'), BOX.replace('// 100', '// 100 if price < 500 else 0'));
  await assert.rejects(compare({ mode: 'before', targets: ['-m', 'pytest'], cwd }), /test_new is red now, but the older version .* does not have this test/);
});
test('a program that writes files and does not end: I do not claim that it never ends', { skip: !python && 'no Python here' }, async () => {
  const { card } = await run({ 'a.py': 'open("mark", "w").close()\nn = 1\nwhile n > 0:\n    n += 1\n' }, 'a.py', { seconds: 2 });
  assert.equal(card.status, 'not_finished'); assert.match(card.why, /^the program did not end in 2 seconds$/); assert.match(card.says[0], /I do not know if it ends later.*a file\.$/);
});
test('Python looks in the wrong folder for a module of the project', { skip: !python && 'no Python here' }, async () => {
  const r = await run({ 'pyproject.toml': '', 'shop/cart.py': CART, 'tools/show.py': 'from shop.cart import Cart\nprint(Cart())\n' }, 'tools/show.py');
  assert.equal(r.card.status, 'crash'); assert.match(r.card.why, /The project has shop, but Python looked in the folder tools/); assert.match(r.card.help.check, /-m/); assert.equal(place(r.card.born), 'show.py:1');
  const no = await run({ 'main.py': 'import not_there_at_all\n' }, 'main.py'); assert.match(no.card.why, /not installed for this Python/);
});
const JS = `class Cart {
  constructor() { this.items = []; }
  add(name, price, count = 1) { this.items.push({ name, price, count }); }
  total() {
    let total = 0;
    for (const i of this.items) total += i.price;
    return total;
  }
}
const load = async id => { await null; return { id, name: id === 1 ? 'Ann' : undefined }; };
module.exports = { Cart, load };
`;
test('the test runner of Node.js: names, async, describe, and an error that the test wants', { skip: !node && 'no Node.js here' }, async () => {
  const files = { 'package.json': '{}', 'cart.js': JS, 'cart.test.js': `const { test, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Cart, load } = require('./cart');
test('empty', () => { assert.equal(new Cart().total(), 0); });
test('two teas', () => {
  const cart = new Cart();
  cart.add('tea', 3, 2);
  assert.equal(cart.total(), 6);
});
`, 'user.test.js': `const { describe, it } = require('node:test');
const assert = require('node:assert');
const { load } = require('./cart');
describe('users', () => {
  it('wants an error', () => { assert.throws(() => { throw new Error('x'); }); });
  it('has a name', async () => {
    const user = await load(2);
    assert.ok(user.name.length > 2);
  });
});
` };
  const [a, b] = await Promise.all([run(files, 'cart.test.js'), run(files, 'node --test user.test.js')]);
  assert.equal(a.card.status, 'test_failed'); assert.equal(a.card.test, 'two teas'); assert.equal(place(a.card.stopped), 'cart.test.js:8'); assert.equal(place(a.card.born), 'cart.js:6');
  assert.equal(b.card.status, 'test_failed'); assert.equal(b.card.test, 'has a name'); assert.equal(place(b.card.stopped), 'user.test.js:8'); assert.equal(place(b.card.born), 'cart.js:10');
});
test('TypeScript: the types are taken out by Node.js, and we show the text of the person', { skip: !types && 'no Node.js 22.18 or newer here' }, async () => {
  const files = { 'package.json': '{ "type": "module" }', 'src/account.ts': `export interface Entry { text: string; cents: number }
export class Account<T extends Entry = Entry> {
  private entries: T[] = [];
  add(entry: T): this { this.entries.push(entry); return this; }
  last(n: number): T[] {
    return this.entries.slice(this.entries.length - n - 1);
  }
}
`, 'src/main.ts': `import { Account, type Entry } from './account';
const a = new Account<Entry>();
a.add({ text: 'tea', cents: -350 });
const big = a.last(1).find((e): boolean => e.cents > 0)!;
console.log(big.text);
`, 'src/account.test.ts': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Account } from './account.js';
test('the newest', () => {
  const a = new Account().add({ text: 'a', cents: 1 }).add({ text: 'b', cents: 2 });
  assert.equal(a.last(1).length, 1);
});
` };
  const [a, b] = await Promise.all([run(files, 'src/main.ts'), run(files, 'src/account.test.ts')]);
  assert.equal(a.card.status, 'crash'); assert.equal(a.card.why, 'big is undefined, and undefined has no .text'); assert.equal(place(a.card.stopped), 'main.ts:5'); assert.equal(place(a.card.born), 'main.ts:4'); assert.equal(a.card.born.text, files['src/main.ts'].split('\n')[3]);
  assert.equal(b.card.status, 'test_failed'); assert.equal(place(b.card.born), 'account.ts:6');
});
test('a program with this name in the folder wins, and tests are not started for normal files', { skip: !python && 'no Python here' }, () => {
  const cwd = write({ 'test_me.py': 'print(1)\n', 'test_own.py': 'def test_a():\n    pass\n\nif __name__ == "__main__":\n    test_a()\n', 'a_test.py': 'def test_a():\n    pass\n' });
  assert.equal(detect(['test_me.py'], cwd).tests, undefined); assert.equal(detect(['test_own.py'], cwd).tests, undefined);
  if (pytest) assert.equal(detect(['a_test.py'], cwd).shown, '-m pytest a_test.py');
});
test('TypeScript: enum, and private in a constructor. Everything stays at its place', { skip: !types && 'no Node.js that knows TypeScript' }, async () => {
  const shape = `export enum Kind {
  Small = 1,
  Big = Small << 2,   // 4
  Huge,
  Name = 'name', 'two words' = "x",
}
export const enum Side { Left, Right }
class Base { constructor(public title: string) {} }
export class Box extends Base {
  constructor(private readonly size: number | null, protected kinds: Map<string, Kind> = new Map(), title: string) {
    super(title);
    this.kinds.set(title, Kind.Big);
  }
  half(): number { return this.size!.valueOf() / 2; }
  kind(name: string): Kind { return this.kinds.get(name) as Kind; }
}
`, main = `import { Kind, Side, Box } from './shape.ts';
function inside() { enum Own { A, B = 10, C } return [Own.A, Own.C, Own[10]].join(); }
const box = new Box(7, undefined, 'tea');
console.log(Kind[4], Kind.Huge, Kind.Name, Side.Right, JSON.stringify(Kind), inside());
console.log(box.half(), box.kind('tea'), box.title);
const empty = new Box(null, undefined, 'cup');
console.log(empty.half());
`;
  const r = await run({ 'package.json': '{"type":"module"}', 'shape.ts': shape, 'main.ts': main }, 'main.ts'), plain = spawnSync(types.program, ['--experimental-transform-types', '--no-warnings', 'main.ts'], { cwd: r.cwd, encoding: 'utf8' });
  assert.equal(r.result.stdout, plain.stdout); assert.match(plain.stdout, /^Big 5 name 1 .*0,11,B\n3\.5 4 tea\n$/);
  assert.equal(r.card.status, 'crash'); assert.match(r.card.why, /this\.size.* is null/); assert.equal(place(r.card.stopped), 'shape.ts:14'); assert.equal(place(r.card.born), 'main.ts:6');
  const chain = r.card.chain.map(x => `${place(x)} ${x.why}`).join('\n'); assert.match(chain, /shape\.ts:10 .*size/, chain);
  const bad = await run({ 'a.ts': 'namespace A { export const x = 1; }\nconsole.log(A.x);\n' }, 'a.ts'); assert.equal(bad.card.status, 'build_failed'); assert.match(bad.card.why, /more than a type, and Node\.js cannot run it/); assert.equal(place(bad.card.stopped), 'a.ts:1');
});
