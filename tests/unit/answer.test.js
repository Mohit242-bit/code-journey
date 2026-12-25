'use strict';
// The answer of the calm view: which places "Show me how it happened" visits, and the words of the headline. No browser is needed for that.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = vm.createContext({ document: { documentElement: {} }, window: {} });
for (const f of ['dom.js', 'draw.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../../viewer', f), 'utf8'), box);
const get = name => vm.runInContext(name, box), plain = x => JSON.parse(JSON.stringify(x));
const at = (line, step, more) => ({ file: 'a.c', line, step, kind: 'returned', why: `line ${line}`, ...more });
const info = (chain, card) => ({ stop: 90, born: 10, card: { status: 'crash', why: 'divided by zero', stopped: { file: 'a.c', line: 9 }, born: { file: 'a.c', line: 1 }, chain, ...card } });

test('the way of the value: in the order in which it happened, each place once, the error at the end', () => {
  const way = plain(get('tourOf')(info([at(5, 50), at(1, 10), at(5, 50, { why: 'and again' })])));
  assert.deepEqual(way.map(x => x.line), [1, 5, 9]);
  assert.equal(way[0].made, true); assert.equal(way[1].why, 'line 5. And again'); assert.equal(way[2].end, true);
});
test('the way never shows a place that the recording does not know, a guess, or something after the error', () => {
  const way = plain(get('tourOf')(info([at(3, -1), at(4, 40, { kind: 'could' }), at(6, 95), at(1, 10)])));
  assert.deepEqual(way.map(x => x.line), [1, 9]);
});
test('a very long way is cut, but the beginning and the error stay', () => {
  const way = plain(get('tourOf')(info(Array.from({ length: 30 }, (_, i) => at(20 + i, 20 + i)))));
  assert.equal(way.length, 8); assert.equal(way[0].made, true); assert.equal(way[7].end, true);
});
test('no way without a place where it stopped', () => {
  assert.equal(get('tourOf')({ stop: -1, born: -1, card: { chain: [], stopped: { file: 'a.c', line: 3 } } }).length, 0);
  assert.equal(get('tourOf')({ stop: 5, born: -1, card: { chain: [], stopped: null } }).length, 0);
});
test('the headline of an endless program names its lines, and other headlines stay as they are', () => {
  const words = get('whyWords'), card = lines => ({ why: 'the program did not end', stopped: { file: 'a.c', line: 2 }, chain: lines.map(l => at(l, l, { kind: 'repeats' })) });
  assert.equal(words(card([3, 2])), 'lines 2 to 3 run again and again');
  assert.equal(words(card([2])), 'line 2 runs again and again');
  assert.equal(words(card([])), '');
  assert.equal(words({ why: 'divided by zero', chain: [] }), 'divided by zero');
});
test('the marked line never says that an endless program stopped by itself', () => {
  assert.equal(get('stopWords')('never_ends'), 'still here when I stopped it'); assert.equal(get('stopWords')('crash'), 'it stopped here');
});
test('a name is only found as a whole word', () => {
  const names = get('names');
  assert.equal(names('the program did not end', 'n'), false); assert.equal(names('n is not set', 'n'), true); assert.equal(names('user.address is undefined, and', 'user.address'), true);
});
