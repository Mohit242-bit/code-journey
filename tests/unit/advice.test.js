'use strict';
// The explanations for beginners: a fixed table. Every kind of card should have one.
const test = require('node:test');
const assert = require('node:assert');
const { tryC, write } = require('../helpers/try');
const { explain, warnings } = require('../../engine/advice');
const { follow } = require('../../engine/session');

const REASONS = ['used an empty pointer (NULL)', 'used a pointer that points nowhere', 'gave the same memory back two times', 'used memory that was already given back', 'wrote outside its memory block', 'read outside a global array',
  'index 8 is outside the array, it has places 0 to 6', 'wrote 9 bytes into name, but it has room for 8', 'a function calls itself and never stops', 'divided by zero', '13 * 479001600 does not fit into the type int', 'shifted by 40 bits, but only 0 to 31 are possible',
  'gave back the address of x, which is gone when f() ends', 'gave back memory that was not made with malloc', 'a size is negative', 'asked for far too much memory', 'the function ended without giving back a value',
  'nobody caught the exception out_of_range: the map has no such key', 'nobody caught the exception MyError', 'top() needs a value, but open is empty', 'place 3 does not exist in v, it has only the places 0 to 2', 'used a place that does not exist in the container', '*it got the end of the list: there is no value',
  'gave the memory back in the wrong way: new needs delete, new[] needs delete[], malloc needs free', 'gave an object back as another type'];
test('every kind of crash is explained', () => { for (const why of REASONS) assert.ok(explain({ status: 'crash', why }), why); });
test('every other ending is explained', () => { for (const status of ['used_before_set', 'never_ends', 'still_waits', 'waits_for_input', 'too_much_memory', 'not_there']) assert.ok(explain({ status, why: '' }), status); assert.equal(explain({ status: 'ok' }), null); });

test('messages of the compiler in simple words', async () => {
  const say = async (text, more = {}) => (await follow({ targets: ['main.c'], cwd: write({ 'main.c': text, ...more }), input: '', deep: false })).card;
  const all = await Promise.all([say('int main(void) { int x = 3 return x; }\n'), say('int main(void) { return cuont; }\n'), say('#include "n.h"\nint main(void) { return 0; }\n', { 'inc/n.h': '' }), say('int curl_easy_init(void);\nint main(void) { return curl_easy_init(); }\n')]);
  assert.deepEqual(all.map(c => c.status), Array(4).fill('build_failed'));
  assert.match(all[0].help.means, /ends with a ;/); assert.match(all[1].help.means, /"cuont"/); assert.match(all[2].help.check, /-Iinc/); assert.match(all[3].help.check, /-lcurl/);
});

test('warnings of the compiler stand on the card, but only for lines that ran', async () => {
  const { card } = await tryC('#include <stdio.h>\nstatic void never(int a) {\n  if (a = 2) puts("x");\n}\nint main(int argc, char **argv) {\n  int a = 0;\n  if (argc > 5) never(a);\n  if (a = 1) puts("one");\n  int *p = NULL;\n  return *p;\n}\n');
  assert.equal(card.status, 'crash'); assert.deepEqual(card.warnings.map(w => w.line), [8]); assert.match(card.warnings[0].text, /==/);
});

test('a warning that we cannot say in simple words is not shown', () => {
  assert.deepEqual(warnings('a.c:3:4: warning: something very strange [-Wstrange]\na.c:4:4: warning: if statement has empty body [-Wempty-body]\n', '/x').map(w => w.line), [4]);
});
