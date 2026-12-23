'use strict';
// The sentences, the rounds and the data of the screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const { tryC } = require('../helpers/try');
const { View } = require('../../engine/view');

async function look(text, options) { const r = await tryC(text, { deep: false, ...options }); return new View({ about: r.about, card: r.card, journey: r.journey, stdout: r.result.stdout, folder: r.folder }); }
const words = (v, n) => v.step({ n }).say.map(x => (Array.isArray(x) ? x[1] : x)).join('');
const all = v => v.j.steps.map((s, n) => `${s.line}: ${words(v, n)}`);

test('sentences for a loop, a check and a change', async () => {
  const v = await look('#include <stdio.h>\nint main(void) {\n  int sum = 0;\n  for (int i = 0; i < 3; i++) {\n    if (i == 1)\n      sum += 10;\n  }\n  printf("%d\\n", sum);\n}\n'), t = all(v);
  assert.ok(t.includes('3: sum is now 0.') || t[0].startsWith('2: main starts'), t.join('\n'));
  assert.ok(t.includes('4: i is now 0. Is i < 3 true? 0 < 3: yes, round 1 of 3 begins.'), t.join('\n'));
  assert.ok(t.includes('5: Is i == 1 true? 0 == 1: no.'), t.join('\n'));
  assert.ok(t.includes('5: Is i == 1 true? 1 == 1: yes.'), t.join('\n'));
  assert.ok(t.includes('6: sum changes from 0 to 10.'), t.join('\n'));
  assert.ok(t.includes('4: i changes from 2 to 3. Is i < 3 true? 3 < 3: no, so the loop ends after 3 rounds.'), t.join('\n'));
  assert.ok(t.some(x => x.endsWith('It prints "10\\n".')), t.join('\n'));
});

test('calls say what goes in and what comes out', async () => {
  const v = await look('static int twice(int x) {\n  return x * 2;\n}\nint main(void) {\n  int a = twice(21);\n  return a - 42;\n}\n'), t = all(v).join('\n');
  assert.match(t, /It calls twice with x = 21\./);
  assert.match(t, /twice starts with x = 21\./);
  assert.match(t, /twice gave back 42\. a is now 42\./);
  const id = v.j.calls.find(c => c.fn === 'twice').id, [l] = v.labels({ ids: [id] });
  assert.equal(l.args, '21'); assert.equal(l.back, '42');
});

test('results of functions that stand on one line are right, or not told', async () => {
  const v = await look('static int twice(int x) { return x * 2; }\nstatic int same(int x) { return x; }\nstatic int two(int x) { if (x) return 7; return 8; }\nstatic int add(int a, int b) { return a + b; }\nint main(void) {\n  int a = twice(21), b = same(5), c = two(1), d = two(0);\n  if (add(a, b) != 47) return 1;\n  return c + d - 15;\n}\n');
  const back = Object.fromEntries(v.labels({ ids: v.j.calls.map(c => c.id) }).map(l => [`${l.fn}(${l.args})`, l.back]));
  assert.deepEqual(back, { 'main()': back['main()'], 'twice(21)': '42', 'same(5)': '5', 'two(1)': '7', 'two(0)': '8', 'add(42, 5)': '' });
});

test('a line that only calls a function with fixed values has its own step', async () => {
  const v = await look('static int n;\nstatic void add(int x) { n += x; }\nint main(void) {\n  add(1);\n  add(2);\n  add(3);\n  return n - 6;\n}\n');
  for (const line of [4, 5, 6]) assert.equal(v.j.steps.filter(s => s.line === line).length, 1, `line ${line}`);
});

test('a crash never says that the function ends', async () => {
  const v = await look('struct a { int x; };\nstatic int get(struct a *p) {\n  return p->x;\n}\nint main(void) {\n  return get(0);\n}\n'), t = words(v, v.card.stopped.step);
  assert.match(t, /^The program stops here: used an empty pointer \(NULL\)\. p is NULL\.$/);
});

test('rounds of an outer loop show the array after each round', async () => {
  const v = await look('int main(void) {\n  int a[3] = {3, 2, 1};\n  for (int i = 0; i < 2; i++)\n    for (int j = 0; j < 2 - i; j++)\n      if (a[j] > a[j + 1]) {\n        int t = a[j];\n        a[j] = a[j + 1];\n        a[j + 1] = t;\n      }\n  return a[0] - 1;\n}\n');
  const outer = v.j.loops.find(l => l.line === 3), t = v.rounds({ id: outer.id });
  assert.deepEqual(t.columns, ['i', 'a']);
  assert.deepEqual(t.rows.map(r => r.values), [{ i: '0', a: '[2, 1, 3]' }, { i: '1', a: '[1, 2, 3]' }]);
});

test('data: arrays with marks, tables, lists with arrows, bit fields', async () => {
  const v = await look('#include <stdlib.h>\nstruct n { int v; struct n *next; };\nint main(void) {\n  int m[2][3] = {{1, 2, 3}, {4, 5, 6}}, a[3] = {7, 8, 9}, i = 1;\n  struct { unsigned on:1, level:3; } f = {1, 5};\n  struct n *x = malloc(sizeof *x);\n  x->v = 5;\n  x->next = malloc(sizeof *x);\n  x->next->v = 6;\n  x->next->next = NULL;\n  a[i] = m[1][2];\n  return a[i] - 6;\n}\n');
  const n = v.j.steps.findIndex(s => s.line === 11), d = v.step({ n }).data, main = d.frames[0];
  assert.deepEqual(main.arrays.find(a => a.names[0] === 'm').table.rows.map(r => r.map(c => c.text)), [['1', '2', '3'], ['4', '5', '6']]);
  const a = main.arrays.find(x => x.names[0] === 'a');
  assert.deepEqual(a.cells.map(c => c.text), ['7', '6', '9']);
  assert.deepEqual(a.cells[1].marks, ['i']);
  assert.ok(a.cells[1].isNew);
  assert.equal(main.rows.find(r => r.name === 'f').text, '{on: 1, level: 5}');
  assert.deepEqual(d.things.list.map(t => t.title), ['5', '6']);
  assert.equal(d.things.list[0].links[0].to, d.things.list[1].id);
});

test('who set it, and all its values', async () => {
  const v = await look('int main(void) {\n  int total = 0;\n  total = 5;\n  total += 2;\n  return total - 7;\n}\n'), n = v.j.steps.length - 1, r = v.step({ n }).data.frames[0].rows.find(x => x.name === 'total');
  assert.equal(v.who({ ...r, n }).stops[0].line, 4);
  assert.deepEqual(v.history({ ...r, n }).list.map(x => x.text), ['0', '5', '7']);
});

test('texts in password variables are never shown', async () => {
  const v = await look('#include <string.h>\nint main(void) {\n  char password[20] = "hunter2abc";\n  const char *api_key = "abc";\n  char key[8] = "name";\n  return strlen(password) + strlen(api_key) + strlen(key) == 17 ? 0 : 1;\n}\n');
  const text = v.j.steps.map((s, n) => JSON.stringify(v.step({ n })).replace(/"line":\d+/g, '')).join('');
  assert.ok(!text.includes('hunter2'), 'the password is visible');
  assert.ok(text.includes('hidden')); assert.ok(text.includes('name'));
  assert.equal(JSON.stringify(v.find({ text: 'hunter2abc' })).includes('Became'), false);
});

test('search finds functions, values and lines', async () => {
  const v = await look('#include <stdio.h>\nstatic int area(int w, int h) {\n  int size = w * h;\n  return size;\n}\nint main(void) {\n  printf("%d\\n", area(6, 7));\n}\n');
  assert.deepEqual(v.find({ text: 'area' }).map(g => g.title), ['Functions', 'Lines that ran']);
  assert.equal(v.find({ text: '42' })[0].items[0].text, 'size = 42');
});
