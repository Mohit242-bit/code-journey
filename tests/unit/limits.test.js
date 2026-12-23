'use strict';
// A program may be greedy, stubborn or strange. The computer of the user must stay healthy, and the card must stay true.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tryC, write, temporary } = require('../helpers/try');
const { follow, savedRuns } = require('../../engine/session');
const { run } = require('../../engine/run');
const { build, detect } = require('../../engine/build');
const { Journey } = require('../../engine/journey');
const { makeCard } = require('../../engine/card');

test('a program that asks for more and more memory is stopped, and the line is named', async () => {
  const cwd = write({ 'main.c': '#include <stdlib.h>\n#include <string.h>\nint main(void) {\n  for (;;) {\n    char *p = malloc(8 << 20);\n    memset(p, 1, 8 << 20);\n  }\n}\n' }), program = await build(detect(['main.c'], cwd));
  const r = await run({ program, folder: path.join(temporary(), 'run'), cwd, input: '', seconds: 20, memory: 600 }), card = makeCard(new Journey(program, r.recording), r);
  assert.equal(card.status, 'too_much_memory'); assert.equal(card.born.line, 5); assert.match(card.chain[0].why, /asked for \d+ MB in \d+ blocks/);
});

test('copies cannot fill the disk', async () => {
  const { folder, card } = await tryC('#include <string.h>\nstatic char a[1 << 20], b[1 << 20];\nint main(void) {\n  for (int i = 0; i < 400; i++) memcpy(a, b, sizeof a);\n  return a[5];\n}\n', { deep: false });
  assert.equal(card.status, 'ok');
  assert.ok(fs.statSync(path.join(folder, 'run.rec.data')).size <= 2 ** 27, 'not more than 128 MB');
});

test('a child that lives on does not hold us up', async () => {
  const t = Date.now(), { card, result } = await tryC('#include <stdio.h>\n#include <unistd.h>\nint main(void) {\n  if (fork() == 0) { sleep(6); return 0; }\n  puts("done");\n  return 0;\n}\n', { deep: false });
  assert.equal(result.stdout, 'done\n'); assert.equal(card.status, 'ok'); assert.equal(card.left.length, 1);
  assert.ok(Date.now() - t < 5500);
});

test('two runs in the same second get two folders', async () => {
  const cwd = write({ 'a.c': 'int main(void) { return 1; }\n', 'b.c': 'int main(void) { return 2; }\n' });
  const all = await Promise.all(['a.c', 'b.c', 'a.c'].map(f => follow({ targets: [f], cwd, input: '', deep: false })));
  assert.equal(new Set(all.map(r => r.folder)).size, 3); assert.deepEqual(all.map(r => r.result.code), [1, 2, 1]); assert.equal(savedRuns(cwd).length, 3);
});

test('a number that is too big for its type: the program goes on, and the card tells it', async () => {
  const { card, result } = await tryC('#include <stdio.h>\nint main(void) {\n  int f = 1;\n  for (int i = 1; i < 15; i++)\n    f = f * i;\n  printf("%d\\n", f);\n  return 0;\n}\n');
  assert.equal(result.stdout, '1278945280\n');                 // the same as the normal program
  assert.equal(card.status, 'too_big'); assert.equal(card.stopped.line, 5); assert.match(card.why, /479001600 \* 13 does not fit into the type int/);
});

test('sleeping is not "never ends", and two threads that wait for each other are shown', async () => {
  const a = await tryC('#include <unistd.h>\nint main(void) {\n  sleep(60);\n  return 0;\n}\n', { seconds: 1.5, deep: false });
  assert.equal(a.card.status, 'still_waits'); assert.equal(a.card.stopped.line, 3); assert.match(a.card.why, /sleep\(\)/);
  const b = await tryC(`#include <pthread.h>
#include <unistd.h>
pthread_mutex_t a = PTHREAD_MUTEX_INITIALIZER, b = PTHREAD_MUTEX_INITIALIZER;
void *other(void *p) {
  pthread_mutex_lock(&b);
  usleep(100000);
  pthread_mutex_lock(&a);
  return p;
}
int main(void) {
  pthread_t t;
  pthread_create(&t, 0, other, 0);
  pthread_mutex_lock(&a);
  usleep(100000);
  pthread_mutex_lock(&b);
  return 0;
}
`, { seconds: 1.5, deep: false });
  assert.equal(b.card.status, 'still_waits'); assert.deepEqual(b.card.chain.map(c => c.line).sort((x, y) => x - y), [7, 15]);
});

test('a crash in another thread shows the values of that thread', async () => {
  const { card } = await tryC('#include <pthread.h>\n#include <stddef.h>\nstruct job { int *data; };\nstatic void *work(void *p) {\n  struct job *j = p;\n  int v = *j->data;\n  return (void *)(long)v;\n}\nint main(void) {\n  int x = 1;\n  struct job good = { &x }, bad = { NULL };\n  pthread_t t;\n  pthread_create(&t, NULL, work, &good);\n  pthread_join(t, NULL);\n  pthread_create(&t, NULL, work, &bad);\n  pthread_join(t, NULL);\n  return 0;\n}\n', { deep: false });
  assert.equal(card.status, 'crash'); assert.equal(card.stopped.line, 6); assert.deepEqual(card.bad, [{ name: 'j->data', value: 'NULL' }]); assert.equal(card.born.line, 11);
});

test('lines that do not touch the memory are steps too', async () => {
  const { journey } = await tryC('#include <unistd.h>\nint main(void) {\n  int n = 0;\n  usleep(1);\n  for (;;) {\n    n++;\n    if (n == 2)\n      break;\n  }\n  close(9);\n  return n;\n}\n', { deep: false });
  const lines = journey.steps.map(s => s.line);
  for (const l of [4, 8, 10]) assert.ok(lines.includes(l), `line ${l} in ${lines}`);
  assert.equal(lines.filter(l => l === 8).length, 1);
});

test('endless recursion is found quickly', async () => {
  const t = Date.now(), { card } = await tryC('static int f(int n) {\n  return f(n + 1) + 1;\n}\nint main(void) {\n  return f(0);\n}\n', { deep: false });
  assert.equal(card.status, 'crash'); assert.match(card.why, /never stops/); assert.ok(Date.now() - t < 20000);
});
