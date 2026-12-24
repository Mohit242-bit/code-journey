'use strict';
// "This is wrong. Why?" and "Why did this line not run?": one question after the other, until we stand at the wrong line. The answers are chosen by their text, like a person does.
const test = require('node:test');
const assert = require('node:assert/strict');
const { write, tryC } = require('../helpers/try');
const { follow, openRun } = require('../../engine/session');
const { viewOf } = require('../../engine/view');
const { LANGUAGES } = require('../../engine/tape/languages');

const has = Object.fromEntries(Object.values(LANGUAGES).map(l => [l.id, !!l.find('/')])), skip = (...l) => (l.every(x => has[x]) ? false : 'this language is not on this computer');
const run = async (file, text, more = {}) => { const cwd = write({ [file]: text }); return viewOf(await follow({ targets: [file], args: [], cwd, input: '', seconds: 20, ...more })); };
const button = (q, words) => { const all = q.groups.flatMap(g => g.list), x = all.find(b => words.test(`${b.text} | ${b.value || ''} | ${b.note || ''}`)); assert.ok(x, `no button ${words} in "${q.title}":\n${all.map(b => `  ${b.text} | ${b.value || ''} | ${b.note || ''}`).join('\n')}`); return x.answer; };
/** Asks, clicks on the buttons one after the other, and gives back the last question */
function click(view, from, ...words) { const answers = []; let q = view.ask('why', { ...from, answers }); for (const w of words) { answers.push(button(q, w)); q = view.ask('why', { ...from, answers }); } return q; }
const RIGHT = /^(All of this is right|This line is wrong|The values are right|No\. )/, line = q => q.place && q.place.line;

const SHOP = `PRICES = {"tea": 3.5, "cup": 7.0}


def discount(count):
    if count > 10:
        return 0.9
    return 1.0


def bill(order):
    lines = []
    total = 0
    for item, count in order:
        price = PRICES.get(item, 0)
        if price == 0:
            lines.append(f"{item}: not here")
            continue
        total += price * count * discount(count)
        lines.append(f"{item}: {price * count * discount(count):.2f}")
    if total > 100:
        lines.append("free delivery")
    lines.append(f"Total: {total:.2f}")
    return lines


def save(lines):
    # writes a file
    print(lines)


try:
    text = "\\n".join(bill([("tea", 10), ("cup", 2), ("Gum", 4)]))
except KeyError:
    text = "nothing"
print(text)
for word in []:
    print(word)
`;

test('Python: a wrong number of the output leads to the check that said no', { skip: skip('python') }, async () => {
  const v = await run('shop.py', SHOP), q = click(v, { text: '35.00' }, /^discount\(count\)|^price \* count \* discount/, /return 0.9/);
  assert.equal(q.title, 'This check said no'); assert.equal(line(q), 5); assert.match(q.notes[0], /10 > 10/);
  const end = click(v, { text: '35.00' }, /discount/, /return 0.9/, RIGHT);
  assert.ok(end.done); assert.equal(end.title, 'This line is wrong'); assert.equal(line(end), 5); assert.match(end.notes[0], /should not say no/);
  assert.equal(v.ask('why', { text: 'not printed at all' }).title, 'The program did not print this text');
  assert.equal(v.ask('why', {}).title, 'What is wrong?');
});
test('Python: the wrong result begins at the first wrong letter', { skip: skip('python') }, async () => {
  const v = await run('shop.py', SHOP, { expected: 'tea: 35.00\ncup: 14.00\nGum: 2.00\nTotal: 51.00' }), q = v.ask('why', {});
  assert.equal(line(q), 16); assert.equal(line(click(v, {}, /should not run/, /price == 0/)), 15);
  assert.equal(line(click(v, {}, /should not run/, /price == 0/, /^price \|/)), 14);
});
test('Python: why did this line not run?', { skip: skip('python') }, async () => {
  const v = await run('shop.py', SHOP), ask = (n, ...w) => click(v, { name: 'shop.py', line: n }, ...w);
  assert.equal(ask(6).title, 'Line 6 did not run, because this check said no'); assert.match(ask(6).notes.join(' '), /It said no 4 times|It said no \d times, and never yes|With the values: 2 > 10/);
  assert.equal(ask(21).title, 'Line 21 did not run, because this check said no'); assert.equal(line(ask(21)), 20); assert.equal(line(ask(21, /^total/)), 18);
  assert.equal(ask(28).title, 'Line 28 did not run, because nobody called save()'); assert.deepEqual(ask(28).groups, []);
  assert.equal(ask(34).title, 'Line 34 did not run, because no error came');
  assert.equal(ask(37).title, 'Line 37 did not run, because the loop had nothing to go through'); assert.equal(line(ask(37)), 36);
  assert.equal(ask(27).title, 'Line 27 has nothing to run'); assert.equal(ask(2).title, 'Line 2 has nothing to run');
  assert.match(ask(18).title, /This line ran, 2 times/);
});
test('Python: a line after return, after an error, and a function that is only called from a line that did not run', { skip: skip('python') }, async () => {
  const v = await run('left.py', `def find(words, word):
    for w in words:
        if w == word:
            return w
        print("no")
    print("not found")
    return None


def helper():
    print("help")


def main():
    if find(["a", "b"], "a") is None:
        helper()
    number = int("x1")
    print(number)


main()
print("end")
`), ask = (n, ...w) => click(v, { name: 'left.py', line: n }, ...w);
  assert.equal(ask(5).title, 'Line 5 did not run. The program left before, in line 4'); assert.equal(line(ask(5, /w == word/)), 3);
  assert.equal(ask(6).title, 'Line 6 did not run. The program left before, in line 4');
  assert.equal(ask(11).title, 'Line 11 did not run, because nobody called helper()'); assert.match(ask(11, /helper\(\)/).title, /^Line 16 did not run, because this check said no/);
  assert.equal(ask(18).title, 'Line 18 did not run. An error came before, in line 17'); assert.match(ask(18).notes.join(' '), /ValueError/);
  assert.match(ask(22).title, /^Line 22 did not run. An error came before, in line 21/);
});
test('Python: a sorted list. The thing is right, only its place is wrong', { skip: skip('python') }, async () => {
  const v = await run('order.py', `class Version:
    def __init__(self, text):
        self.text = text
        self.parts = text.split(".")

    def __lt__(self, other):
        return self.parts < other.parts

    def __str__(self):
        return self.text


print(" < ".join(str(v) for v in sorted(Version(t) for t in ["1.9", "1.10", "1.2"])))
`), q = v.ask('why', { text: '1.10' });
  assert.equal(q.title, 'sorted() made this order'); assert.ok(q.groups.some(g => /comparisons/.test(g.title) && g.list.length >= 2));
  assert.equal(line(click(v, { text: '1.10' }, /__lt__.*\| True/)), 7);
  assert.equal(line(click(v, { text: '1.10' }, /__lt__.*\| True/, /^self\.parts/)), 4);
});
test('Python: a value on the screen, a field that nobody changed, a loop that ended too early', { skip: skip('python') }, async () => {
  const v = await run('state.py', `class Lamp:
    def __init__(self):
        self.on = False

    def press(self, hard):
        if hard > 5:
            self.on = True


lamp = Lamp()
lamp.press(5)
n = 0
while n < 3:
    n += 1
print(lamp.on, n)
`), from = { text: 'False' };
  assert.equal(line(click(v, from)), 3); assert.equal(line(click(v, from, /self\.on = True/)), 6); assert.equal(line(click(v, from, /self\.on = True/, /^hard/)), 11);
  assert.equal(line(click(v, { text: '3' }, /^n \|/, /one more round/)), 13);
  const last = v.ask('step', { n: v.p.steps.length - 1 }), n = last.data.frames.flatMap(f => f.rows).find(r => r.name === 'n');
  const q = v.ask('why', { addr: n.addr, n: last.n }); assert.equal(line(q), 14); assert.match(q.title, /n = 3/);
});
test('JavaScript: undefined at the stop, a variable of the outer function, filter with a small function', { skip: skip('javascript') }, async () => {
  const v = await run('shop.js', `const users = [{ name: 'Ann', age: 17 }, { name: 'Ben', age: 18 }];
function count(list) {
  let n = 0;
  list.forEach(u => { if (u.age > 18) n += 1; });
  return n;
}
console.log('adults', count(users));
console.log(users.filter(u => u.age < 18).map(u => u.name).join(', '));
const eve = users.find(u => u.name === 'Eve');
console.log(eve.age);
`);
  assert.equal(line(click(v, { text: '0' }, /count\(users\)/, /n \+= 1/)), 4);
  assert.equal(line(click(v, {}, /^eve/)), 9);
  const f = v.ask('why', { text: 'Ann' }); assert.ok([1, 8].includes(line(f)));
  assert.equal(v.ask('why', { name: 'shop.js', line: 5 }).title.startsWith('This line ran'), true);
});
test('Java: which append() wrote this place?', { skip: skip('java') }, async () => {
  const v = await run('Bill.java', `import java.util.*;

public class Bill {
  static String line(String name, int cents) {
    StringBuilder b = new StringBuilder();
    b.append(name).append(": ");
    b.append(cents / 100);
    b.append('.').append(cents % 100);
    return b.toString();
  }

  public static void main(String[] args) {
    Map<String, Integer> prices = new LinkedHashMap<>();
    prices.put("tea", 350);
    prices.put("gum", 105);
    for (Map.Entry<String, Integer> e : prices.entrySet()) System.out.println(line(e.getKey(), e.getValue()));
    if (args.length > 3) System.out.println("many");
  }
}
`), q = v.ask('why', { text: '5', at: undefined });
  assert.equal(line(q), 8); assert.ok(q.groups.some(g => g.list.some(b => b.text === 'cents' && b.value === '105')));
  assert.equal(line(click(v, { text: '5' }, RIGHT)), 8);
  assert.equal(v.ask('why', { name: 'Bill.java', line: 17 }).title.startsWith('This line ran'), true);
});
test('Python: the value of a check. A function that gave its input back unchanged is worth a question', { skip: skip('python') }, async () => {
  const v = await run('half.py', `def discount(total):
    if total > 100:
        return total * 0.9
    return total


assert discount(100) == 90
`), q = v.ask('why', {});
  assert.equal(line(q), 4); assert.equal(q.title, 'This line made 100'); assert.match(q.notes.join(' '), /We begin at discount\(100\) = 100/);
  assert.equal(line(click(v, {}, /return total \* 0\.9/)), 2); const end = click(v, {}, /return total \* 0\.9/, RIGHT); assert.ok(end.done); assert.equal(line(end), 2);
  assert.equal(line(click(v, {}, /^total \| 100/)), 7);
});
test('C has no such questions yet, and says nothing wrong', async () => {
  const v = viewOf(openRun((await tryC('#include <stdio.h>\nint main(void) { printf("%d\\n", 3); return 0; }\n')).folder));
  assert.ok(!v.ask('start').why); assert.throws(() => v.ask('why', {}), /unknown question/);
});

const MORE = `class Rule:
    def __init__(self, low, high):
        self.low = low
        self.high = high

    @property
    def size(self):
        return self.high - self.low

    def __contains__(self, n):
        return n >= self.low and n <= self.high + 1


def log(f):
    def inner(*args, **more):
        return f(*args, **more)
    return inner


@log
def join(parts, sep="-"):
    return sep.join(map(str, parts))


def groups(items, n):
    out = []
    for x in items:
        if len(out) == n + 1:
            yield out
            out = []
        out.append(x)
    if out:
        yield out


def wide(rule, size):
    return size > 3


rule = Rule(3, 6)
print("good", [n for n in range(1, 10) if n in rule])
for g in groups("abcde", 2):
    print(join(g, sep="/"))
print("all small:", all(n < 4 for n in [1, 2, 4]))
print("strong" if wide(rule, rule.size) else "weak")
for n in [5, 6]:
    if n > 6:
        print("big", n)
print("end")
`;
const at = text => MORE.split('\n').findIndex(l => l.includes(text)) + 1;      // the line with this text
test('Python: a list with if, an own "in", all(), a value through *args, a property beside the call', { skip: skip('python') }, async () => {
  const v = await run('main.py', MORE);
  // 7 is in the list, because "n in rule" said yes, because of "self.high + 1"
  let q = click(v, { text: '7]' }, /^\[n for/, /\| 7 \|/); assert.equal(line(q), at('"good"')); assert.match(q.groups.map(g => g.title).join(), /It is in the list because this check said yes/);
  q = click(v, { text: '7]' }, /^\[n for/, /\| 7 \|/, /^n in rule .*7 in rule/, /^n in rule \| True/, RIGHT); assert.equal(q.done, true); assert.equal(line(q), at('return n >='));
  const left = click(v, { text: '7]' }, /^\[n for/).groups.find(g => /left out/.test(g.title)); assert.deepEqual(left.list.map(x => x.text), ['1 in rule', '2 in rule', '8 in rule', '9 in rule']);
  // "a/b/c" went through *args. The list came out of groups(), where the check in line 28 is wrong
  q = click(v, { text: 'a/b/c' }, /^parts/); assert.match(q.title, /\["a", "b", "c"\]/);
  assert.equal(line(q), at('out = []'));
  const way = q.groups.flatMap(g => g.list).filter(x => /^w/.test(x.answer)).map(x => x.text); assert.ok(way.includes('yield out'), way.join(' ; '));
  assert.equal(line(click(v, { text: 'a/b/c' }, /^parts/, /^yield out/, /^len\(out\) == n \+ 1/)), at('if len(out) =='));
  assert.match(click(v, { text: 'end' }, /^This line should not run/).title, /This line always runs/);
  // all(): what was it for every thing?
  const each = click(v, { text: 'False' }).groups[0].list; assert.deepEqual(each.map(x => [x.text, x.value]), [['n < 4   (n = 1)', 'True'], ['n < 4   (n = 2)', 'True'], ['n < 4   (n = 4)', 'False']]);
  // rule.size is a property and runs first. The answer comes from wide()
  q = click(v, { text: 'weak' }, /^wide\(/); assert.equal(line(q), at('return size > 3'));
});
test('something is missing in the output: the checks between the piece before and this one', { skip: skip('python') }, async () => {
  const v = await run('main.py', MORE);
  let q = click(v, { text: 'end' }, /something is missing before it/); assert.match(q.title, new RegExp(`What is missing before line ${at('"end"')}\\?`)); assert.equal(line(q), at('"strong"'));
  assert.deepEqual(q.groups[0].list.map(x => `${x.text} ${x.value}`), ['n > 6   (6 > 6) no', 'for n in [5, 6]: 2 rounds']);
  q = click(v, { text: 'end' }, /something is missing before it/, /^n > 6/, RIGHT); assert.equal(q.done, true); assert.equal(line(q), at('if n > 6'));
  q = v.ask('why', { end: true, answers: [] }); assert.equal(q.done, true); assert.match(q.title, /belongs between these lines/); assert.equal(line(q), at('"end"'));
});
test('JavaScript and Java: a missing piece, an empty text, a setter that nobody called', { skip: skip('javascript', 'java') }, async () => {
  const js = await run('main.js', `const rows = ['tea', 'cup'];
let out = '';
for (const r of rows) {
  out += r;
  if (r.length > 3) out += '!';
  out += ';';
}
console.log(out);
`);
  let q = click(js, { text: ';' }, /something is missing before it/); assert.match(q.groups[0].list[0].text, /r\.length > 3/); assert.equal(line(click(js, { text: ';' }, /something is missing before it/, /r\.length > 3/, RIGHT)), 5);
  const java = await run('Main.java', `import java.util.*;

public class Main {
  static class Node {
    private String note;
    private final int size;
    Node(int size) { this.size = size; }
    void setNote(String note) { this.note = note; }
    String getNote() { return note; }
  }

  static void mark(Node n) {
    if (n.size > 3) {
      n.setNote("big");
    }
  }

  public static void main(String[] args) {
    Node n = new Node(3);
    mark(n);
    StringBuilder text = new StringBuilder();
    text.append("node ");
    for (int i = 1; i < n.size - 1; i++) {
      text.append("[]");
    }
    if (n.getNote() != null) {
      text.append(n.getNote());
    }
    text.append(" end");
    System.out.println(text);
  }
}
`);
  q = click(java, { text: 'end' }, /something is missing before it/); assert.match(q.title, /before line 29/); assert.equal(line(q), 24);
  q = click(java, { text: 'end' }, /something is missing before it/, /getNote\(\) != null/, /^n\.getNote\(\)/); assert.match(JSON.stringify(q.groups), /n\.size > 3/);
  assert.equal(line(click(java, { text: 'end' }, /something is missing before it/, /getNote\(\) != null/, /^n\.getNote\(\)/, /n\.size > 3/, RIGHT)), 13);
});
