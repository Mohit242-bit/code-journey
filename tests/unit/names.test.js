'use strict';
// Every value on the screen must carry the right name, also inside a->b[i], and every thread must be named.
const test = require('node:test');
const assert = require('node:assert');
const { tryC } = require('../helpers/try');
const { View } = require('../../engine/view');
const { KIND } = require('../../engine/recording');

test('p->list[i] is three reads with three names', async () => {
  const { journey: j, card } = await tryC(`#include <stddef.h>
struct in { int *data; int own[3]; struct in *next; };
int main(void) {
  int d[2] = { 5, 6 }, i = 1;
  struct in a = { d, { 7, 8, 9 }, NULL }, *j = &a;
  int *list[2] = { d, NULL };
  int x = j->data[i];
  x += j->own[i];
  x += list[0][i];
  j->next = j;
  x = j->next->own[2];
  j->data = NULL;
  return j->data[i] + x;
}
`, { deep: false });
  const reads = line => [...new Set([...j.callOf.keys()].filter(i => j.rec.kind[i] === KIND.LOAD && j.at(i).line === line).map(i => j.nameOf(i)))];
  assert.deepEqual(reads(7), ['j', 'j->data', 'i', 'j->data[i]']); assert.deepEqual(reads(8), ['j', 'i', 'j->own[i]', 'x']);
  assert.deepEqual(reads(9), ['list[0]', 'i', 'list[0][i]', 'x']); assert.deepEqual(reads(11), ['j', 'j->next', 'j->next->own[2]']);
  assert.equal(card.status, 'crash'); assert.deepEqual(card.bad, [{ name: 'j->data', value: 'NULL' }]); assert.equal(card.born.line, 12);
});

test('sentences say which thread runs, and a pointer names the variable of another thread', async () => {
  const { journey, card, about, folder } = await tryC(`#include <pthread.h>
static void *work(void *p) {
  int n = *(int *)p;
  return (void *)(long)n;
}
int main(void) {
  int part[2] = { 1, 10 };
  pthread_t t;
  pthread_create(&t, 0, work, &part[1]);
  pthread_join(t, 0);
  return 0;
}
`, { deep: false });
  const v = new View({ about, card, journey, folder, stdout: '', stderr: '' }), say = journey.steps.map((_, n) => v.ask('step', { n }).say.map(p => (typeof p === 'string' ? p : p[1])).join(''));
  assert.equal(say[0], 'Main thread: main starts.');
  assert.ok(say.some(s => /^Thread 2: work starts with p → part\[1\]/.test(s)), say.join('\n')); assert.ok(say.includes('Thread 2: n is now 10.'), say.join('\n'));
});

test('a line that only goes on after a call did not run twice', async () => {
  const { journey, card, about, folder } = await tryC('static int two(void) {\n  return 2;\n}\nint main(void) {\n  int a = two() + two();\n  return a - 4;\n}\n', { deep: false });
  const v = new View({ about, card, journey, folder, stdout: '', stderr: '' }), counts = v.ask('file', { name: v.ask('start').files[0].name }).counts;
  assert.equal(counts[5], 1); assert.equal(counts[2], 2);
});
