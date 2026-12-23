'use strict';
// The parts of the engine that read files and text.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const path = require('path');
const source = require('../../engine/source');
const { Memory, KNOWN, NOT_SET } = require('../../engine/memory');
const { Elf } = require('../../engine/elf');
const { Dwarf, variables, nameOf } = require('../../engine/dwarf');
const { pattern } = require('../../engine/session');
const { detect } = require('../../engine/build');
const { write, tryC } = require('../helpers/try');

test('names at a line and column', () => {
  source.remember({ f: ['  p->next = q->list[i].size;', '  ++count;', '  total += a[i];', '  *out = x;'].join('\n') });
  assert.equal(source.nameAt('f', 1, 3), 'p');
  assert.equal(source.nameAt('f', 1, 6), 'p->next');
  assert.equal(source.nameAt('f', 2, 3), 'count');
  assert.equal(source.nameAt('f', 3, 9), 'total');
  assert.equal(source.nameAt('f', 3, 12), 'a[i]');
  assert.equal(source.nameAt('f', 9, 1), '');
});

test('arguments of a call', () => {
  assert.deepEqual(source.args('a, f(b, c), "x,y", d[1, 2]) + 1'), ['a', 'f(b, c)', '"x,y"', 'd[1, 2]']);
  source.remember({ f: '  scanf("%d", &n);' });
  assert.equal(source.filledArgument('f', 1, 3, 0), 'n');
});

test('memory: a copy does not change when the original changes', () => {
  const m = new Memory(0, 0);
  m.mark(4090, 16, NOT_SET);
  m.write(4094, Uint8Array.of(1, 2, 3, 4));                    // over the border of two pages
  const copy = m.copy();
  m.put(4094, 4, 9, 0);
  assert.deepEqual([...copy.read(4094, 4)], [1, 2, 3, 4]);
  assert.deepEqual([...m.read(4094, 4)], [9, 0, 0, 0]);
  copy.put(4094, 1, 7, 0);
  assert.equal(m.byte(4094), 9);
  assert.equal(copy.state(4090), NOT_SET);
  assert.equal(copy.state(4094), KNOWN);
  assert.equal(copy.read(4092, 4), null);
  assert.deepEqual(copy.text(4094, 10), { text: '\u0007\u0002\u0003\u0004', open: true });
});

test('names, types and lines of a program', () => {
  const folder = write({ 'a.c': 'struct point { int x, y; };\nstatic int add(struct point *p, long n) {\n  int sum = p->x + p->y;\n  return sum + (int)n;\n}\nint main(void) {\n  struct point p = {1, 2};\n  return add(&p, 3) - 6;\n}\n' }), out = path.join(folder, 'a');
  execFileSync('clang', ['-gdwarf-4', '-O0', '-o', out, path.join(folder, 'a.c')]);
  const d = new Dwarf(new Elf(out)), unit = d.load(d.units[0]), add = unit.functions.find(f => f.name === 'add');
  assert.deepEqual(variables(add).map(v => [v.name, nameOf(v.type)]), [['p', 'point *'], ['n', 'long'], ['sum', 'int']]);
  assert.equal(d.place(add.low).fn, 'add');
  assert.equal(d.place(add.low).line, 2);
  assert.deepEqual([...new Set(d.rows(unit).filter(r => r[2]).map(r => r[2]))].sort((a, b) => a - b), [2, 3, 4, 6, 7, 8]);
});

test('patterns for own files', () => {
  assert.ok(pattern('src/**').test('src/a/b.c'));
  assert.ok(pattern('*.c').test('a.c'));
  assert.ok(!pattern('*.c').test('deps/a.c'));
});

test('how is a project built?', () => {
  const make = write({ 'Makefile': 'all:\n', 'src/a.c': '' });
  assert.equal(detect(['./src/a'], make).root, make);
  assert.equal(detect(['./bill'], write({ 'CMakeLists.txt': '' })).kind, 'cmake');
  const plain = write({ 'bill.c': 'int main(void) {}', 'list.c': 'int f;', 'other.c': 'int main(void) {}' });
  assert.deepEqual(detect(['./bill'], plain).files.map(f => path.basename(f)), ['bill.c', 'list.c']);
  assert.throws(() => detect(['x.py'], plain), /There is no program x.py/);
  assert.throws(() => detect(['./nothing'], write({ 'a.txt': '' })), /There is no program ..nothing/);
});

test('the memory of every step can be rebuilt', async () => {
  const { journey: j } = await tryC('int main(void) {\n  int a = 1;\n  a = 2;\n  a = 3;\n  return a - 3;\n}\n');
  const v = variables(j.calls[0].die).find(x => x.name === 'a'), at = j.calls[0].frame + v.die.frame, seen = j.steps.map((s, i) => { const b = j.memoryAfter(i).read(at, 4); return b && b.readInt32LE(0); });
  assert.deepEqual(seen.filter((x, i) => x !== seen[i - 1]).filter(x => x !== null), [1, 2, 3]);
  assert.equal(j.memoryAfter(j.steps.findIndex(s => s.line === 2)).read(at, 4).readInt32LE(0), 1, 'going back works too');
});
