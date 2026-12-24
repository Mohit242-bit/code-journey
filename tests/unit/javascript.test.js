'use strict';
// JavaScript: the story, waiting (await), modules, the card, error messages, and all ways in which a run can end.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tell } = require('../helpers/tape');
const { write } = require('../helpers/try');
const { follow } = require('../../engine/session');

const js = (files, options) => tell(typeof files === 'string' ? { 'main.js': files } : files, options);
const has = (all, list) => { for (const line of list) assert.ok(all.includes(line), `${line}\n---\n${all}`); };
const at = place => place && [path.basename(place.file), place.line];

test('every line is told in simple words', async () => {
  const { all, card } = await js(`class Shop {
  constructor(name) { this.name = name; this.items = []; }
  add(what, price = 2) {
    this.items.push({ what, price });
    return this.items.length;
  }
}
const shop = new Shop('Bio');
let n = 0;
for (const w of ['tea', 'jam']) {
  n = shop.add(w);
}
const prices = { tea: 2 };
prices.tea += 1;
while (n > 0) {
  n--;
}
switch (prices.tea) {
  case 1: n = 5; break;
  case 3: n = 7; break;
}
try {
  null.x;
} catch (e) {
  console.log(e.name);
}
console.log(n, prices);
`);
  assert.equal(card.status, 'ok', card.why);
  has(all, ['8: It calls Shop.constructor with name = "Bio".', '2: this.name is now "Bio".', '8: The new Shop is ready.', '10: The loop goes through ["tea", "jam"]. Round 1 of 2 begins: w = "tea".', '4: this.items gets {what: "jam", price: 2} at the end. Now it has 2 things.',
    '11: Shop.add gave back 2. n changes from 1 to 2.', '14: prices.tea changes from 2 to 3.', '15: Is n > 0 true? 1 > 0: yes, round 2 of 2 begins.', '16: n changes from 1 to 1 - 1 = 0.', '18: It is the case 3.', '20: n changes from 0 to 7.', '23: The exception TypeError is thrown', 'It is caught in line 24.', '27: It prints "7 { tea: 3 }".']);
});

test('waiting: await, promises, and who goes on when', async () => {
  const { all, card } = await js(`const wait = (ms, v) => new Promise(done => setTimeout(done, ms, v));
async function load(id) {
  const price = await wait(5, id * 2);
  return price;
}
load(4).then(p => {
  console.log(p);
});
console.log('first');
`);
  assert.equal(card.status, 'ok', card.why);
  has(all, ['6: load waits now (await), so the main program goes on.', '3: load wakes up and goes on. price is now 8.', '4: load gives back 8. Who waits for it can go on now. Then the small function runs with p = 8.']);
  assert.ok(all.indexOf('It prints "first"') < all.indexOf('load wakes up'), all);
});

test('every round of a loop has its own variable, and map calls the small function', async () => {
  const { all } = await js('const all = [];\nfor (let i = 0; i < 2; i++) {\n  all.push(() => i);\n}\nconsole.log(all.map(f => f()).join());\nconst [a, { b = 4, ...rest }] = [1, { c: 5 }];\n');
  has(all, ['2: i changes from 0 to 0 + 1 = 1. Is i < 2 true? 1 < 2: yes, round 2 of 2 begins.', 'map calls the small function', '3: The small function starts. It gives back 0.', '3: The small function starts. It gives back 1.', 'It prints "0,1"', '6: a is now 1. b is now 4. rest is now {c: 5}.']);
});

test('module.exports has its name, and a field of later is not shown before', async () => {
  const { all } = await js('module.exports = { a: 1 };\nexports.b = 2;\nmodule.exports.c = 3;\n');
  has(all, ['1: module.exports is now {a: 1}.', '2: exports.b is now 2.', '3: module.exports.c is now 3.']);
});

test('a value is followed through two files, with require and with import', async () => {
  const total = 'total(prices) {\n  let s = 0;\n  for (const p of prices) {\n    s += p.price;\n  }\n  return s;\n}\n', list = await Promise.all([
    js({ 'main.js': "const { total } = require('./shop');\nconst prices = [{ price: 3 }, null];\nconsole.log(total(prices));\n", 'shop.js': `module.exports.total = function ${total}` }),
    js({ 'main.mjs': "import { total } from './shop.mjs';\nconst prices = [{ price: 3 }, null];\nconsole.log(total(prices));\n", 'shop.mjs': `export function ${total}` })]);
  for (const { card } of list) { assert.equal(card.status, 'crash'); assert.match(card.why, /p is null, and null has no \.price/); assert.equal(card.stopped.line, 4); assert.match(card.stopped.file, /shop\.m?js$/); assert.equal(card.born.line, 2); assert.match(card.born.file, /main\.m?js$/); assert.ok(card.help); }
});

test('mistakes with files and modules', async () => {
  const [name, field, link, common, file, file2, pack, ring] = await Promise.all([
    js({ 'main.js': "const { total } = require('./shop');\nconsole.log(total([1, 2]));\n", 'shop.js': 'function total(l) {\n  return l.length;\n}\nmodule.exports = { totl: total };\n' }),
    js({ 'main.js': "const shop = require('./shop');\nconsole.log(shop.total([1, 2]));\n", 'shop.js': 'exports.totl = l => l.length;\n' }),
    js({ 'main.mjs': "const a = 1;\nimport { totl } from './shop.mjs';\nconsole.log(totl, a);\n", 'shop.mjs': 'const x = 2;\nexport const total = x;\n' }),
    js({ 'main.mjs': "import { totl } from './shop.js';\nconsole.log(totl);\n", 'shop.js': 'module.exports = Object.assign({}, { total: 1 });\n' }),
    js({ 'main.js': "const a = 1;\nconst shop = require('./shopp');\nconsole.log(shop, a);\n", 'shop.js': 'exports.a = 1;\n' }),
    js({ 'main.mjs': "\nimport shop from './shopp.mjs';\nconsole.log(shop);\n", 'shop.mjs': 'export default 1;\n' }),
    js({ 'main.mjs': "import x from 'not-here-at-all';\nx();\n" }),
    js({ 'main.js': "const { a } = require('./a');\nconsole.log(a());\n", 'a.js': "const { b } = require('./b');\nexports.a = () => b() + 1;\n", 'b.js': "const { a } = require('./a');\nexports.b = () => a();\n" }),
  ].map(p => p.then(x => x)));
  assert.deepEqual([at(name.card.born), name.card.chain[1] && name.card.chain[1].line], [['main.js', 1], 4]);
  assert.match(field.card.why, /shop has no \.total\(\)\. Is it \.totl\(\)\?/);
  assert.deepEqual(at(link.card.stopped), ['main.mjs', 2]); assert.match(link.card.why, /gives no totl to others, but it gives total/); assert.equal(link.card.chain[0].line, 2); assert.ok(link.card.help);
  assert.match(common.card.why, /shop\.js gives no totl to others/);
  assert.deepEqual(at(file.card.stopped), ['main.js', 2]); assert.match(file.card.why, /no file "\.\/shopp", but there is shop\.js/);
  assert.deepEqual(at(file2.card.stopped), ['main.mjs', 2]); assert.match(file2.card.why, /no file "\.\/shopp\.mjs", but there is shop\.mjs/);
  assert.match(pack.card.why, /package not-here-at-all is not there/);
  assert.deepEqual(at(ring.card.born), ['b.js', 1]); assert.match(ring.card.chain[0].why, /need each other/);
  for (const x of [name, field, link, common, file, file2, pack, ring]) assert.ok(!x.r.result.stderr.includes('_cj_'), x.r.result.stderr);
});

test('error messages are the ones of Node.js, with the lines and the names that the person wrote', async () => {
  const files = { 'main.js': "const { a } = require('./a');\nconst o = { deep: { go() { return a(null); } } };\ntry { o.deep.go(); } catch (e) { console.log(e.stack.split('\\n').slice(0, 5).join('\\n')); }\nconsole.log(String(o.deep.go), (x => x + 1).toString());\n", 'a.js': 'exports.a = b => {\n  return [1].map(x => x + b.c.d);\n};\n' };
  const { folder, r } = await js(files), real = spawnSync(process.execPath, ['main.js'], { cwd: folder, encoding: 'utf8' });
  assert.equal(r.result.stdout, real.stdout); assert.match(r.result.stdout, /at exports\.a /);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['.journey', 'a.js', 'main.js']);
});

test('all ways to end', async () => {
  const [endless, timer, server, exits, broken, deep, thrown, promise, check] = await Promise.all([
    js('let n = 1;\nwhile (n > 0) {\n  n = n < 5 ? n + 1 : 5;\n}\n', { seconds: 2 }), js("console.log('a');\nsetInterval(() => {}, 100000);\n", { seconds: 2 }), js("const http = require('http');\nhttp.createServer(() => {}).listen(0, '127.0.0.1');\n", { seconds: 2 }), js("console.log('x');\nprocess.exit(3);\n"), js({ 'main.mjs': 'const a = 1;\nconst a = 2;\n' }),
    js('function f(n) {\n  return f(n + 1);\n}\nf(0);\n'), js("const x = 5;\nif (x > 3) {\n  throw new Error('too big');\n}\n"), js('async function f(u) {\n  return u.name;\n}\nconst users = [];\nf(users[0]);\n'), js("const assert = require('assert');\nconst x = 5;\nassert.equal(x, 3);\n"),
  ]);
  assert.equal(endless.card.status, 'never_ends'); assert.equal(endless.card.born.line, 2); assert.match(JSON.stringify(endless.card.bad), /the same/);
  assert.equal(timer.card.status, 'still_waits'); assert.match(timer.card.why, /a timer keeps it alive/); assert.equal(server.card.status, 'still_waits'); assert.match(server.card.why, /server/);
  assert.equal(exits.card.status, 'stopped_itself'); assert.match(exits.card.why, /number 3/);
  assert.equal(broken.card.status, 'build_failed'); assert.equal(broken.card.stopped.line, 2); assert.match(broken.r.result.stderr, /const a = 2;\n {6}\^/);
  assert.equal(deep.card.status, 'crash'); assert.match(deep.card.why, /calls itself/); assert.equal(deep.card.born.line, 2);
  assert.equal(thrown.card.status, 'stopped_itself'); assert.match(thrown.card.why, /too big/); assert.equal(thrown.card.stopped.line, 3);
  assert.equal(promise.card.status, 'crash'); assert.equal(promise.card.born.line, 5); assert.match(promise.all, /2: Nobody catches this, so the program will end/);
  assert.equal(check.card.status, 'stopped_itself', check.card.why); assert.equal(check.card.stopped.line, 3); assert.equal(check.card.born.line, 2);
});

test('a very long run keeps the last part, and does not invent the number of a round', async () => {
  const { card, r, lines } = await js('function f(k = null) {\n  let n = 0;\n  while (n < 60000) {\n    n += 1;\n  }\n  return k.x;\n}\nconsole.log(f());\n', { events: 60000, seconds: 20 });
  assert.equal(card.status, 'crash', card.why); assert.ok(r.journey.rec.lost); assert.equal(card.stopped.line, 6); assert.equal(card.born.line, 1);
  assert.match(lines[3], /yes, the next round begins\.$/); assert.ok(!lines.some(l => /round \d+ of/.test(l)));
});

test('waiting for the keyboard is not called endless', async () => {
  const folder = write({ 'main.js': "const rl = require('readline').createInterface({ input: process.stdin });\nrl.question('Who? ', name => {\n  console.log(name);\n  rl.close();\n});\n" }), { PassThrough } = require('stream');
  const s = new PassThrough(), r = await follow({ targets: ['main.js'], cwd: folder, seconds: 2, stream: s, onStart: stop => setTimeout(stop, 2500) });
  assert.equal(r.card.status, 'waits_for_input', r.card.why); s.destroy();
});

test('memory without an end is stopped', async () => {
  const { card } = await js("const x = [];\nwhile (true) {\n  x.push('a'.repeat(5000000) + x.length);\n  x[x.length - 1].charCodeAt(4);\n}\n", { seconds: 20, memory: 400 });
  assert.equal(card.status, 'too_much_memory', card.why); assert.ok(card.stopped.line >= 2);
});

test('passwords are hidden, and HTML stays text', async () => {
  const { data, all } = await js("const password = 'hunter2';\nconst user = { token: 'abc123def456ghi', name: '<b>x</b>' };\nconsole.log(password.length);\n"), t = JSON.stringify(data(-1));
  assert.ok(!t.includes('hunter2') && !t.includes('abc123'), t); assert.ok(!all.includes('hunter2') && !all.includes('abc123'), all); assert.ok(t.includes('<b>x</b>'));
});

test('packages are not recorded, and their functions stay library functions', async () => {
  const { card, all, r } = await js({ 'main.js': "const twice = require('twice');\nconst list = [1, 2].map(n => twice(n));\nconsole.log(list);\n", 'node_modules/twice/index.js': 'module.exports = function twice(n) {\n  let r = n;\n  r *= 2;\n  return r;\n};\n' });
  assert.equal(card.status, 'ok', card.why); assert.equal(r.result.stdout, '[ 2, 4 ]\n'); assert.ok(!all.includes('r is now'), all); has(all, ['list is now [2, 4]']);
});

test('the command: node main.js with words, and --expect', () => {
  const folder = write({ 'calc.js': 'exports.add = (a, b) => {\n  return a - b;\n};\n', 'main.js': "const { add } = require('./calc');\nconsole.log(add(1, Number(process.argv[2])));\n" });
  const cj = (...a) => spawnSync(process.execPath, [path.join(__dirname, '../../cli/cj.js'), 'run', ...a], { cwd: folder, encoding: 'utf8', input: '' });
  const one = cj('--json', 'node', 'main.js', '2'), two = cj('--json', '--expect', '3', 'main.js', '2');
  assert.equal(JSON.parse(one.stdout).status, 'ok', one.stderr); assert.deepEqual(JSON.parse(one.stdout).input, ['2']);
  const card = JSON.parse(two.stdout); assert.equal(card.status, 'wrong_output'); assert.deepEqual(at(card.born), ['calc.js', 2]);
});

test('a list is changed by push(), and the new value comes from a function of ours. And: arguments[0] is what the caller gave', async () => {
  const a = await js(`function name(n) {
  const list = [undefined, 'Ann'];
  return list[n];
}
const names = [];
names.push(name(0));
console.log(names[0].length);
`);
  assert.equal(a.card.chain.some(x => /cannot see/.test(x.why)), false, JSON.stringify(a.card.chain));
  assert.ok(a.card.chain.some(x => x.line === 2 || x.line === 3), JSON.stringify(a.card.chain.map(x => [x.line, x.why])));
  const b = await js(`function first() {
  return arguments[0].length;
}
const word = undefined;
first(word, 2);
`);
  assert.deepEqual(b.card.chain.map(x => x.line).slice(0, 2), [5, 4]);
});
