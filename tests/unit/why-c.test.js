'use strict';
// "This is wrong. Why?" and "Why did this line not run?" for C and C++. The answers are chosen by their text, like a person does.
const test = require('node:test');
const assert = require('node:assert/strict');
const { write } = require('../helpers/try');
const { follow } = require('../../engine/session');
const { viewOf } = require('../../engine/view');
const { segments } = require('../../engine/format');

const run = async (file, text, more = {}) => viewOf(await follow({ targets: [file], args: [], cwd: write({ [file]: text }), input: '', seconds: 20, ...more }));
const buttons = q => q.groups.flatMap(g => g.list), show = q => `"${q.title}":\n${buttons(q).map(b => `${b.answer}  ${b.text} | ${b.value || ''} | ${b.note || ''}`).join('\n')}`;
/** Asks, clicks on the buttons one after the other, and gives back the last question */
function click(view, from, ...words) {
  const answers = [];
  let q = view.ask('why', { ...from, answers });
  for (const w of words) { const x = buttons(q).find(b => w.test(`${b.text} | ${b.value || ''} | ${b.note || ''}`)); assert.ok(x, `no button ${w} in ${show(q)}`); answers.push(x.answer); q = view.ask('why', { ...from, answers }); }
  return q;
}
const RIGHT = /^(All of this is right|This line is wrong|The values are right|No\. )/, line = q => q.place && q.place.line;

const SHOP = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct item { char name[16]; int price; int count; struct item *next; };
static struct item *shop;
static int seen;

static void add(const char *name, int price, int count)
{
    struct item *it = malloc(sizeof *it);
    strcpy(it->name, name);
    it->price = price;
    it->count = count;
    it->next = shop;
    shop = it;
}
static int clamp(int x, int most)
{
    if (x > most)
        return most;
    return x;
}
static int total(void)
{
    int sum = 0;
    for (struct item *it = shop; it; it = it->next) {
        if (it->count == 0)
            continue;
        sum += clamp(it->price, 50) * it->count;
        seen++;
    }
    return sum;
}
static const char *size(int sum)
{
    if (sum > 1000)
        return "big";
    else if (sum > 100)
        return "middle";
    return "small";
}
static void never_called(void) { seen = 0; }
int main(int argc, char **argv)
{
    char line[64];
    if (argc > 5)
        never_called();
    add("bread", 40, 2);
    add("milk", 28, 0);
    add("eggs", 72, 3);
    int sum = total();
    snprintf(line, sizeof line, "%s-%03d", size(sum), seen);
    printf("Total: %d (%s)\\n", sum,
           line);
    return 0;
}
`;

test('printf: the format says which argument made which letters', () => {
  assert.deepEqual(segments('"%d+%d"', '12+3').map(s => s.arg), [0, undefined, 1]);
  const s = segments('"%-5s|%5.1f\\n"', 'ab   |  2.5\n', k => (k === 0 ? 'ab' : null));
  assert.deepEqual(s.filter(x => x.arg !== undefined).map(x => [x.arg, x.from, x.to]), [[0, 0, 5], [1, 6, 11]]);
  assert.equal(segments('FORMAT', 'x'), null);                 // a macro: we cannot read it, so we do not guess
  assert.deepEqual(segments('"%*d%%"', '  7%').filter(x => x.arg !== undefined).map(x => x.arg), [1]);
});

test('C: from a wrong number through a function to the check that said no', async () => {
  const v = await run('shop.c', SHOP);
  let q = click(v, { text: '230' });
  assert.equal(line(q), 30); assert.match(q.title, /sum = 230/);
  q = click(v, { text: '230' }, /^sum \| 150/);
  assert.equal(line(q), 30); assert.match(q.title, /sum = 150/);
  q = click(v, { text: '230' }, /^sum \| 150/, /^clamp\(it->price, 50\) \| 50/);
  assert.equal(line(q), 21);
  q = click(v, { text: '230' }, /^sum \| 150/, /^clamp/, RIGHT);
  assert.ok(q.done);
});

test('C: one letter goes back through snprintf()', async () => {
  const v = await run('shop.c', SHOP);
  assert.equal(line(click(v, { text: '002' })), 31);           // seen++
  assert.equal(line(click(v, { text: 'middle' })), 40);        // return "middle"
  const q = click(v, { text: 'middle' }, /return "big"/);
  assert.equal(line(q), 37); assert.match(q.title, /said no/);
});

test('C: why did this line not run?', async () => {
  const v = await run('shop.c', SHOP), ask = l => click(v, { name: 'shop.c', line: l });
  assert.match(ask(38).title, /did not run, because this check said no/);
  assert.match(ask(41).title, /left before, in line 40/);
  assert.match(ask(43).title, /nobody called never_called/);
  assert.match(ask(4).title, /nothing to run/);
  assert.match(ask(29).title, /ran, one time/);
  const idle = v.ask('file', { name: 'shop.c' }).idle;
  assert.deepEqual(idle, [38, 41, 43, 48]);
});

test('C: something is missing at the end', async () => {
  const v = await run('end.c', '#include <stdio.h>\nint main(void) {\n  int n = 3;\n  printf("n %d\\n", n);\n  if (n > 5)\n    printf("big\\n");\n  return 0;\n}\n');
  const q = click(v, { end: true });
  assert.match(q.title, /missing at the end/);
  assert.equal(line(click(v, { end: true }, /n > 5/)), 5);
});

test('C: a crash, and memory that was given back', async () => {
  const v = await run('gone.c', '#include <stdio.h>\n#include <stdlib.h>\nint main(void) {\n  int *a = malloc(8);\n  *a = 4;\n  free(a);\n  printf("%d\\n", *a);\n  return 0;\n}\n');
  assert.equal(line(click(v, {}, /^free\(a\)/)), 6);
});

test('C++: streams, lists, and the comparison that made the order', async () => {
  const v = await run('order.cpp', '#include <algorithm>\n#include <iostream>\n#include <string>\n#include <vector>\nstruct Player { std::string name; int points; };\nstatic bool better(const Player &a, const Player &b) {\n  return a.points < b.points;\n}\nstatic int half(int n) { return n / 2; }\nint main() {\n  std::vector<Player> all{{"bob", 10}, {"ann", 30}, {"eve", 20}};\n  std::sort(all.begin(), all.end(), better);\n  std::cout << 11 << 22 << half(66) << "\\n" << all[0].name << "\\n";\n}\n');
  assert.equal(line(click(v, { text: 'bob' }, /^better\(/)), 7);
  assert.equal(line(click(v, { text: '33' })), 9);
  const q = click(v, { text: '22' });
  assert.equal(line(q), 13); assert.match(q.title, /printed "22"/);
});

test('C: every print stands at its own line, also without a value', async () => {
  const v = await run('p.c', '#include <stdio.h>\nint main(void) {\n  int a = 1;\n  printf("one\\n");\n  puts("two");\n  fputs("three\\n", stdout);\n  putchar(\'x\');\n  return a - 1;\n}\n');
  assert.deepEqual(['one', 'two', 'three', 'x'].map(text => line(click(v, { text }))), [4, 5, 6, 7]);
});

test('C: a constant that was given to a function does not come out of the call in front of it', async () => {
  const v = await run('line.c', '#include <stdio.h>\nstatic int state, marks;\nstatic int clean(void) { marks = 1; return 1; }\nstatic void set(int s) { state = s; }\nstatic void go(void) { clean(); set(7); }\nint main(void) {\n  go();\n  printf("state %d\\n", state);\n  return 0;\n}\n');
  const q = click(v, { text: 'state 7' }, /^state/);
  assert.equal(line(q), 5); assert.doesNotMatch(q.title, /marks/);
});

test('C: the line that made too little memory', async () => {
  const v = await run('room.c', '#include <stdlib.h>\n#include <string.h>\nint main(void) {\n  const char *t = "hello";\n  size_t n = strlen(t);\n  char *p = malloc(n);\n  strcpy(p, t);\n  free(p);\n  return 0;\n}\n');
  const q = click(v, {}, /malloc\(n\).*5 bytes/);
  assert.equal(line(q), 6); assert.match(q.title, /made room for 5 bytes/);
});

test('C: nobody set this place of the list, another place was set', async () => {
  const v = await run('place.c', '#include <stdio.h>\n#include <string.h>\nstatic const char *names[10];\nstatic int count;\nstatic void add(const char *s) {\n  names[count + 1] = s;\n  count++;\n}\nint main(void) {\n  add("one");\n  printf("%zu\\n", strlen(names[0]));\n  return 0;\n}\n');
  assert.equal(line(click(v, {}, /^names\[0\].*NULL/, /names\[1\] = "one"/)), 6);
});

test('C: a table of functions: the wrong place of the table', async () => {
  const v = await run('table.c', '#include <stdio.h>\ntypedef void fn(void);\nstatic void show(void) { puts("show"); }\nstatic void hide(void) { puts("hide"); }\nstatic int state[4], depth;\nstatic fn * const table[2][2] = { { show, hide }, { hide, show } };\nint main(void) {\n  depth = 1;\n  state[depth] = 1;\n  table[state[depth]][1]();\n  return 0;\n}\n');
  const q = click(v, { text: 'show' }, /should not run now/);
  assert.equal(line(q), 10); assert.ok(buttons(q).some(b => b.text === 'state[depth]' && b.value === '1'), show(q));
  assert.equal(line(click(v, { text: 'show' }, /should not run now/, /^state\[depth\]/)), 9);
});
