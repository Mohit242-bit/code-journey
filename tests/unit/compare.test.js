'use strict';
// Compare: two inputs, an older version from git, an older run. And: nothing of the user may change.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { write } = require('../helpers/try');
const { compare } = require('../../engine/compare');
const { matchLines } = require('../../engine/lines');
const { savedRuns } = require('../../engine/session');
const { splitWords } = require('../../engine/command');

const git = (cwd, ...words) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...words], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } });
const commit = cwd => { git(cwd, 'init', '-q'); git(cwd, 'add', '-A'); git(cwd, 'commit', '-qm', 'works'); };
const all = (folder, d = '') => fs.readdirSync(path.join(folder, d), { withFileTypes: true }).flatMap(e => (e.name === '.journey' ? [] : e.isDirectory() ? all(folder, path.join(d, e.name)) : [path.join(d, e.name) + ' ' + fs.readFileSync(path.join(folder, d, e.name), 'base64') + ' ' + fs.statSync(path.join(folder, d, e.name)).mtimeMs]));
const PRICE = '#include <stdio.h>\n#include <string.h>\nstatic int price(const char *name) {\n  if (strcmp(name, "bread") == 0)\n    return 40;\n  return 0;\n}\nint main(int argc, char **argv) {\n  int p = price(argv[1]);\n  printf("%d\\n", 100 / p);\n  return 0;\n}\n';

test('lines of two texts', () => {
  const m = matchLines(['int a = 1;', 'x();', 'y(a, 2);', '}'], ['int a = 1;', 'new();', 'y(a, 3);', '}']);
  assert.deepEqual([...m.to], [0, 1, 0, 3, 4]); assert.deepEqual([...m.changed], [2, 3]);
  assert.deepEqual([...matchLines([], ['a']).to], [0]);
});
test('words of a command line', () => assert.deepEqual(splitWords('./a \'white bread\' "x \\" y" z\\ w \'\''), ['./a', 'white bread', 'x " y', 'z w', '']));

test('two inputs: the decision that goes another way', async () => {
  const cwd = write({ 'p.c': PRICE }), { result: r } = await compare({ mode: 'inputs', targets: ['p.c'], cwd, good: ['bread'], bad: ['milk'] }), d = r.list[r.first];
  assert.deepEqual(r.labels, ['bread', 'milk']); assert.equal(d.kind, 'way'); assert.equal(d.at.line, 4); assert.equal(d.a.next.line, 5); assert.equal(d.b.next.line, 6);
  assert.deepEqual(r.cards.map(c => c.status), ['ok', 'crash']); assert.deepEqual(r.output, { same: false, line: 1, a: '2', b: null });
  assert.ok(r.list.some(x => x.kind === 'end' && x.b.stops && x.b.line === 10));
});
test('the same input twice: no difference, also with addresses, time and random numbers', async () => {
  const cwd = write({ 't.c': '#include <stdio.h>\n#include <stdlib.h>\n#include <time.h>\nint main(void) {\n  struct timespec t;\n  clock_gettime(CLOCK_REALTIME, &t);\n  long n = t.tv_nsec;\n  int *p = malloc(sizeof *p);\n  *p = 3;\n  long q = (long)p % 1000003;\n  int ok = *p + (n < 0) + (q < 0);\n  printf("%d\\n", ok);\n  free(p);\n  return 0;\n}\n' });
  const { result: r } = await compare({ mode: 'inputs', targets: ['t.c'], cwd, good: ['a'], bad: ['a'] });
  assert.deepEqual(r.list, []); assert.equal(r.output.same, true); assert.ok(r.noise > 0);
});
test('my last commit: the changed line is found, and nothing of the user is touched', async () => {
  const cwd = write({ 'src/tax.c': '#include "../inc/bill.h"\nint tax(int price) {\n  return price * GST / 100;\n}\n', 'inc/bill.h': '#define GST 18\nint tax(int price);\n', 'src/main.c': '#include <stdio.h>\n#include "bill.h"\nint main(void) {\n  int t = tax(50);\n  printf("%d\\n", t);\n  return 0;\n}\n', 'src/Makefile': 'bill: main.o tax.o\n\t$(CC) -o $@ $^\n%.o: %.c\n\t$(CC) -I../inc -c $< -o $@\n', '.gitignore': '*.o\n' });
  commit(cwd);
  fs.writeFileSync(path.join(cwd, 'src/tax.c'), '#include "../inc/bill.h"\n// 18 percent\nint tax(int price) {\n  return GST / 100 * price;\n}\n');
  const files = all(cwd), state = git(cwd, 'status', '--porcelain'), { result: r } = await compare({ mode: 'before', targets: ['./bill'], cwd: path.join(cwd, 'src') });
  const d = r.list[r.first];
  assert.deepEqual(r.output, { same: false, line: 1, a: '9', b: '0' }); assert.match(r.labels[0], /^before \(HEAD [0-9a-f]{7}\)$/);
  assert.equal(d.at.file, 'main.c'); assert.equal(d.at.line, 4); assert.equal(d.a.value, '9'); assert.equal(d.b.value, '0');
  assert.deepEqual(all(cwd).filter(f => !f.startsWith('.git/index ')), files.filter(f => !f.startsWith('.git/index '))); assert.equal(git(cwd, 'status', '--porcelain'), state);
});
test('a new line and a line that was taken away', async () => {
  const cwd = write({ 'a.c': 'int main(void) {\n  int a = 1;\n  a += 2;\n  a += 4;\n  return a - 7;\n}\n' });
  commit(cwd);
  fs.writeFileSync(path.join(cwd, 'a.c'), 'int main(void) {\n  int a = 1;\n  a += 4;\n  return a - 7;\n}\n');
  let d = (await compare({ mode: 'before', targets: ['a.c'], cwd })).result.list[0];
  assert.equal(d.removed, true); assert.equal(d.at.old, true); assert.equal(d.at.text, 'a += 2;');
  fs.writeFileSync(path.join(cwd, 'a.c'), 'int main(void) {\n  int a = 1;\n  a += 2;\n  if (a) a = 0;\n  a += 4;\n  return a - 7;\n}\n');
  d = (await compare({ mode: 'before', targets: ['a.c'], cwd })).result.list[0];
  assert.equal(d.added, true); assert.equal(d.at.line, 4);
});
test('an older run', async () => {
  const cwd = write({ 'p.c': PRICE.replace('return 0;\n}\nint main', 'return 5;\n}\nint main') }), follow = require('../../engine/session').follow;
  await follow({ targets: ['p.c'], args: ['milk'], cwd, input: '', deep: false });
  fs.writeFileSync(path.join(cwd, 'p.c'), PRICE);
  const { result: r } = await compare({ mode: 'run', run: savedRuns(cwd)[0] }), d = r.list[r.first];
  assert.deepEqual(r.cards.map(c => c.status), ['ok', 'crash']); assert.equal(d.at.line, 6); assert.equal(d.changed, true); assert.deepEqual([d.a.value, d.b.value], ['5', '0']);
});
test('clear messages: no git, no commit, a version that cannot be built', async () => {
  const cwd = write({ 'p.c': 'int main(void) {\n  return 0\n}\n' });
  await assert.rejects(compare({ mode: 'before', targets: ['p.c'], cwd }), /not in git/);
  commit(cwd);
  fs.writeFileSync(path.join(cwd, 'p.c'), 'int main(void) {\n  return 0;\n}\n');
  await assert.rejects(compare({ mode: 'before', targets: ['p.c'], cwd }), /The older version could not be built/);
  await assert.rejects(compare({ mode: 'before', before: '--help', targets: ['p.c'], cwd }), /does not know a version/);
});
