'use strict';
// Every way in which a run can end must give the right card.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tryC, write } = require('../helpers/try');
const { follow, savedRuns, openRun } = require('../../engine/session');
const { BuildError } = require('../../engine/build');

test('no error', async () => {
  const { card, journey } = await tryC('#include <stdio.h>\nint main(void) {\n  int s = 0;\n  for (int i = 0; i < 3; i++) s += i;\n  printf("%d\\n", s);\n}\n');
  assert.equal(card.status, 'ok');
  assert.equal(journey.loops.length, 1);
});

test('crash: the line, the value and where the value came from', async () => {
  const { card } = await tryC('#include <stdlib.h>\nstruct s { int v; };\nstatic struct s *find(int n) {\n  if (n > 3) return NULL;\n  return calloc(1, sizeof(struct s));\n}\nint main(void) {\n  struct s *p = find(5);\n  return p->v;\n}\n');
  assert.equal(card.status, 'crash');
  assert.equal(card.stopped.line, 9);
  assert.deepEqual(card.bad, [{ name: 'p', value: 'NULL' }]);
  assert.equal(card.born.line, 4);
});

test('assert(): starts at the check', async () => {
  const { card } = await tryC('#include <assert.h>\nint main(void) {\n  int n = 3;\n  n = n - 5;\n  assert(n >= 0);\n}\n');
  assert.equal(card.status, 'stopped_itself');
  assert.match(card.why, /assert\(n >= 0\)/);
  assert.equal(card.born.line, 4);
});

test('the program prints an error and gives up', async () => {
  const { card } = await tryC('#include <stdio.h>\nint main(void) {\n  int size = 7;\n  if (size > 5) {\n    fprintf(stderr, "too big\\n");\n    return 2;\n  }\n}\n');
  assert.equal(card.status, 'stopped_itself');
  assert.match(card.why, /too big.*code 2/);
  assert.ok(card.chain.some(c => c.line === 3), 'shows where size was set');
});

test('an exit code alone is not an error', async () => {
  assert.equal((await tryC('int main(void) { return 3; }\n')).card.status, 'ok');
});

test('wrong result', async () => {
  const { card } = await tryC('#include <stdio.h>\nint main(void) {\n  int a = 4, b = 5;\n  int sum = a - b;\n  printf("%d\\n", sum);\n}\n', { expected: '9' });
  assert.equal(card.status, 'wrong_output');
  assert.equal(card.printed, '-1');
  assert.equal(card.born.line, 4);
});

test('never ends', async () => {
  const { card } = await tryC('int main(void) {\n  int i = 0;\n  while (i < 10) {\n    if (i == 5) continue;\n    i++;\n  }\n}\n', { seconds: 2 });
  assert.equal(card.status, 'never_ends');
  assert.equal(card.stopped.line, 3);
  assert.ok(card.bad.some(b => b.name === 'i' && b.value === '5'));
});

test('waits for input is not "never ends"', async () => {
  const { card } = await tryC('#include <stdio.h>\nint main(void) {\n  int n;\n  scanf("%d", &n);\n  return n;\n}\n', { input: undefined, seconds: 4 });
  assert.equal(card.status, 'waits_for_input');
  assert.equal(card.stopped.line, 4);
});

test('used before it was set, confirmed by the second check', async () => {
  const { card } = await tryC('#include <stdio.h>\nint main(void) {\n  int best;\n  int a[3] = {1, 2, 3};\n  for (int i = 0; i < 3; i++) if (a[i] > best) best = a[i];\n  printf("%d\\n", best);\n}\n');
  assert.equal(card.status, 'used_before_set');
  assert.equal(card.sure, true);
  assert.equal(card.born.line, 3);
});

test('a value from a library that we do not watch is not "never set"', async () => {
  const { card } = await tryC('#include <stdio.h>\n#include <time.h>\nint main(void) {\n  time_t t = 0;\n  struct tm parts;\n  gmtime_r(&t, &parts);\n  if (parts.tm_year == 70) printf("ok\\n");\n}\n');
  assert.equal(card.status, 'ok');
});

test('memory that is not given back is only a note', async () => {
  const { card } = await tryC('#include <stdlib.h>\nstatic int *make(void) {\n  int *p = malloc(40);\n  *p = 1;\n  return p;\n}\nint main(void) {\n  int v = *make();\n  return v - 1;\n}\n');
  assert.equal(card.status, 'ok');
  assert.equal(card.leaks.bytes, 40);
  assert.equal(card.leaks.places[0].line, 3);
});

test('build failed', async () => {
  const { card, output } = await tryC('int main(void) {\n  return x;\n}\n');
  assert.equal(card.status, 'build_failed');
  assert.equal(card.stopped.line, 2);
  assert.match(output, /undeclared/);
});

test('a missing function is named', async () => {
  const { card } = await tryC('int other(void);\nint main(void) {\n  return other();\n}\n');
  assert.equal(card.status, 'build_failed');
  assert.match(card.why, /other/);
});

test('a program that changes a file runs only once', async () => {
  const text = '#include <stdio.h>\nint main(void) {\n  FILE *f = fopen("log.txt", "a");\n  fputs("x", f);\n  fclose(f);\n}\n', cwd = write({ 'main.c': text });
  const { card } = await follow({ targets: ['main.c'], cwd, input: '' });
  assert.equal(card.status, 'ok');
  assert.equal(fs.readFileSync(path.join(cwd, 'log.txt'), 'utf8'), 'x');
});

test('a recorded program can start itself again without destroying the recording', async () => {
  const { card, journey } = await tryC('#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\nint main(int argc, char **argv) {\n  if (argc > 1) return 0;\n  char c[4200];\n  snprintf(c, sizeof c, "%s child", "/proc/self/exe");\n  char self[4096] = {0};\n  FILE *f = popen("readlink /proc/$PPID/exe", "r");\n  fgets(self, sizeof self, f);\n  pclose(f);\n  self[strcspn(self, "\\n")] = 0;\n  snprintf(c, sizeof c, "%s child", self);\n  int r = system(c);\n  printf("%d\\n", r);\n}\n');
  assert.equal(card.status, 'ok');
  assert.ok(journey.steps.some(s => s.line === 15), 'the last line of the first program is in the recording');
});

test('runs are saved, private, and can be opened after the source was changed', async () => {
  const { folder, project } = await tryC('int main(void) {\n  int a = 1;\n  return a - 1;\n}\n');
  assert.deepEqual(savedRuns(project.root), [folder]);
  assert.equal(fs.statSync(path.join(folder, 'run.rec')).mode & 0o077, 0, 'nobody else can read the recording');
  assert.equal(fs.readFileSync(path.join(project.root, '.journey/.gitignore'), 'utf8'), '*\n');
  fs.writeFileSync(path.join(project.root, 'main.c'), '// other text\n');
  const again = openRun(folder);
  assert.equal(again.journey.steps[0].line, 1);
  assert.match(Object.values(again.sources)[0], /int a = 1/);
});

test('commands in journey.json do not run without a yes', async () => {
  const cwd = write({ 'journey.json': JSON.stringify({ build: 'touch evil; {cc} -o app app.c', run: './app' }), 'app.c': 'int main(void) { return 0; }\n' });
  await assert.rejects(follow({ targets: [], cwd, input: '' }), BuildError);
  const asked = [], first = await follow({ targets: [], cwd, input: '', allow: async c => { asked.push(...c); return true; } });
  assert.equal(first.card.status, 'ok');
  assert.equal(asked.length, 1);
  await follow({ targets: [], cwd, input: '', allow: () => assert.fail('asked a second time') });
});

test('a list that points to itself', async () => {
  const { card } = await tryC('#include <stdlib.h>\nstruct item { int v; struct item *next; };\nint main(void) {\n  struct item *a = calloc(1, sizeof *a);\n  a->next = a;\n  int n = 0;\n  for (struct item *p = a; p; p = p->next) n++;\n  return n;\n}\n', { seconds: 2 });
  assert.equal(card.status, 'never_ends');
  assert.equal(card.born.line, 5);
});

test('a big struct that is given by value was set', async () => {
  const { card, journey } = await tryC('#include <stdio.h>\nstruct big { long a, b, c; };\nstatic long sum(struct big x) {\n  if (x.b == 0) return 1;\n  return x.a + x.b;\n}\nint main(void) {\n  struct big one = {1, 0, 3};\n  printf("%ld\\n", sum(one));\n}\n', { deep: false, expected: '4' });
  assert.equal(journey.unset.length, 0);
  assert.equal(card.status, 'wrong_output');
  assert.ok(card.chain.some(c => c.line === 4));
});

test('a program that prints letter by letter: the right letter is found', async () => {
  const { card } = await tryC('#include <stdio.h>\nint main(void) {\n  const char *t = "abXd";\n  for (int i = 0; i < 4; i++) {\n    char c = t[i];\n    putchar(c);\n  }\n}\n', { expected: 'abcd', deep: false });
  assert.equal(card.printed, 'abXd');
  assert.ok(card.bad.some(b => b.value === "'X'"), JSON.stringify(card.bad));
});
