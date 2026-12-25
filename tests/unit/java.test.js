'use strict';
// Java: the story, several files and packages, the compiler, the card, and all ways in which a run can end.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tell } = require('../helpers/tape');
const { write } = require('../helpers/try');
const { follow } = require('../../engine/session');
const { LANGUAGES } = require('../../engine/tape/languages');

const here = !!LANGUAGES.java.find(process.cwd()), only = { skip: here ? false : 'no Java on this computer' };
const java = (files, options) => tell(typeof files === 'string' ? { 'Main.java': files } : files, options);
const main = (body, more = '', head = '') => `${head}public class Main {\n${more}  public static void main(String[] args) {\n${body.split('\n').map(l => '    ' + l).join('\n')}\n  }\n}\n`;
const has = (all, list) => { for (const line of list) assert.ok(all.includes(line), `${line}\n---\n${all}`); };
const at = place => place && [path.basename(place.file), place.line];

test('every line is told in simple words', only, async () => {
  const { all, card, r } = await java(`import java.util.*;
public class Main {
  static class Shop {
    String name; List<String> items = new ArrayList<>();
    Shop(String name) { this.name = name; }
    int add(String what) {
      items.add(what);
      return items.size();
    }
  }
  public static void main(String[] args) {
    Shop shop = new Shop("Bio");
    int n = 0;
    for (String w : List.of("tea", "jam")) {
      n = shop.add(w);
    }
    Map<String, Integer> prices = new HashMap<>();
    prices.put("tea", 2);
    while (n > 0) {
      n--;
    }
    switch (prices.get("tea")) {
      case 1: n = 5; break;
      case 2: n = 7; break;
    }
    try {
      Integer.parseInt("x");
    } catch (NumberFormatException e) {
      System.out.println("bad");
    }
    System.out.println(n + " " + prices);
  }
}
`);
  assert.equal(card.status, 'ok', card.why); assert.equal(r.result.stdout, 'bad\n7 {tea=2}\n');
  has(all, ['12: It calls Shop.constructor with name = "Bio".', '5: this.name changes from null to "Bio".', '12: The new Shop is ready.', '14: The loop goes through List.of("tea", "jam"): ["tea", "jam"]. Round 1 of 2 begins: w = "tea".', '7: items gets "tea" at the end. Now it has 1 thing.',
    '15: Shop.add gave back 2. n changes from 1 to 2.', '18: prices["tea"] is now 2.', '19: Is n > 0 true? 1 > 0: yes, round 2 of 2 begins.', '20: n changes from 1 to 1 - 1 = 0.', '22: It is the case 2.', '27: The exception NumberFormatException is thrown: For input string: "x". It is caught in line 28.']);
});

test('records, enums, small functions, switch with ->, and generic classes', only, async () => {
  const { all, card } = await java(main('List<Pet> pets = List.of(new Pet("Rex", Size.BIG), new Pet("Kit", Size.SMALL));\nList<String> names = pets.stream().filter(p -> p.size() == Size.BIG).map(Pet::name).toList();\nint legs = switch (pets.get(1).size()) { case BIG -> 1; case SMALL -> 2; };\nSystem.out.println(names + " " + legs);', '  enum Size { SMALL, BIG }\n  record Pet(String name, Size size) { }\n', 'import java.util.*;\n'));
  assert.equal(card.status, 'ok', card.why);
  has(all, ['names is now ["Rex"]', 'legs is now 2']);
});

test('several files, packages, and the way of a value from one file to the other', only, async () => {
  const files = { 'src/main/java/shop/Main.java': 'package shop;\n\nimport shop.money.Till;\n\npublic class Main {\n  public static void main(String[] args) {\n    Till t = new Till();\n    t.pay(5);\n    System.out.println(t.rest(null));\n  }\n}\n', 'src/main/java/shop/money/Till.java': 'package shop.money;\n\npublic class Till {\n  private int money = 10;\n  public void pay(int n) { money -= n; }\n  public int rest(Integer more) {\n    return money + more;\n  }\n}\n', 'src/main/java/shop/Broken.java': 'package shop;\nclass Broken { int x = ; }\n' };
  const { card } = await java(files);       // Broken.java is not needed, so it does not disturb
  assert.equal(card.status, 'crash', card.why); assert.match(card.why, /more is null/); assert.deepEqual(at(card.stopped), ['Till.java', 7]); assert.deepEqual(at(card.born), ['Main.java', 9]);
});

test('mistakes that the compiler finds, in simple words', only, async () => {
  const bad = await Promise.all([main('int a = 5'), main('int a = "5";'), main('int a = 5;\nif (a = 5) { }'), main('string s = "a";'), main('System.out.println(cont);', '  static int count = 1;\n'), main('add();', '  void add() { }\n')].map(t => java(t, { most: 0 }).then(x => x.card, e => assert.fail(e.stack))));
  for (const c of bad) { assert.equal(c.status, 'build_failed', c.why); assert.ok(c.help && c.help.means, c.why); }
  assert.deepEqual(bad.map(c => c.stopped.line), [3, 3, 4, 3, 4, 4]);
  [/';' is missing/, /this is a String, but here Java needs an int/, /To compare two values you need ==/, /similar name: String/, /similar name: count/, /this code is static/].forEach((r, i) => assert.match(bad[i].why, r));
});

test('all ways to end', only, async () => {
  const [endless, exits, deep, own, locked, pool, nothing] = await Promise.all([
    java(main('int i = 0;\nwhile (i < 10) {\n  if (i == 5) continue;\n  i++;\n}'), { seconds: 2, most: 0 }), java(main('System.out.println("a");\nSystem.exit(3);')), java(main('f(0);', '  static int f(int n) {\n    return f(n + 1);\n  }\n'), { most: 5 }),
    java(main('pay(3, 5);', '  static class NoMoney extends RuntimeException { NoMoney(String m) { super(m); } }\n  static void pay(int have, int cost) {\n    if (have < cost) throw new NoMoney("only " + have);\n  }\n')),
    java(main('Thread t = new Thread(() -> {\n  synchronized (B) { rest(); synchronized (A) { System.out.println(1); } }\n});\nt.start();\nsynchronized (A) { rest(); synchronized (B) { System.out.println(2); } }', '  static final Object A = new Object(), B = new Object();\n  static void rest() { try { Thread.sleep(200); } catch (InterruptedException e) { } }\n'), { seconds: 3 }),
    java(main('var pool = java.util.concurrent.Executors.newFixedThreadPool(1);\npool.submit(() -> System.out.println("x"));'), { seconds: 3 }), java(main('Integer n = find("x");\nint m = n;', '  static Integer find(String s) {\n    return null;\n  }\n')),
  ]);
  assert.equal(endless.card.status, 'never_ends'); assert.match(JSON.stringify(endless.card.bad), /"value":"5","note":"the same/);
  assert.equal(exits.card.status, 'stopped_itself'); assert.match(exits.card.why, /number 3/); assert.equal(exits.r.result.stdout, 'a\n');
  assert.equal(deep.card.status, 'crash'); assert.match(deep.card.why, /calls itself/);
  assert.equal(own.card.status, 'stopped_itself'); assert.match(own.card.why, /only 3/); assert.ok(!own.all.includes('I did not see'), own.all);
  assert.match(locked.card.why, /wait for each other/, locked.card.status); assert.match(pool.card.why, /thread pool/, pool.card.status); assert.equal(pool.card.born.line, 3);
  assert.equal(nothing.card.status, 'crash'); assert.equal(nothing.card.stopped.line, 7); assert.equal(nothing.card.born.line, 3);
});

test('the keyboard: numbers are read, and an end that comes too early is explained', only, async () => {
  const t = main('Scanner in = new Scanner(System.in);\nint n = in.nextInt();\nSystem.out.println(n * 2);', '', 'import java.util.*;\n'), [good, empty, word] = await Promise.all([java(t, { input: '21\n' }), java(t), java(t, { input: 'two\n' })]);
  assert.equal(good.card.status, 'ok'); has(good.all, ['n is now 21', 'It prints "42"']);
  assert.match(empty.card.why, /wanted more input/); assert.match(word.card.why, /wanted a whole number/); assert.equal(word.card.stopped.line, 5);
  const folder = write({ 'Main.java': t }), { PassThrough } = require('stream'), s = new PassThrough(), r = await follow({ targets: ['Main.java'], cwd: folder, seconds: 2, stream: s, onStart: stop => setTimeout(stop, 2500) });
  assert.equal(r.card.status, 'waits_for_input', r.card.why); s.destroy();
});

test('a very long run keeps the last part, and does not invent the number of a round', only, async () => {
  const { card, r, lines } = await java(main('int n = 0;\nwhile (n < 60000) {\n  n += 1;\n}\nString k = args.length > 5 ? "a" : null;\nk.trim();'), { events: 60000 });
  assert.equal(card.status, 'crash', card.why); assert.ok(r.journey.rec.lost); assert.equal(card.stopped.line, 8); assert.equal(card.born.line, 7);
  assert.match(lines.find(l => /round begins/.test(l)) || lines.slice(0, 5).join(), /yes, the next round begins\.$/); assert.ok(!lines.some(l => /round \d+ of/.test(l)));
});

test('passwords are hidden, and HTML stays text', only, async () => {
  const { data, all } = await java(main('String password = "hunter2";\nString html = "<b>x</b>";\nSystem.out.println(password.length());')), t = JSON.stringify(data(-1));
  assert.ok(!t.includes('hunter2'), t); assert.ok(!all.includes('hunter2'), all); assert.ok(t.includes('<b>x</b>'));
});

test('the command: java Main.java with words, --expect, and nothing new in the folder of the program', only, () => {
  const folder = write({ 'Calc.java': 'class Calc {\n  static int add(int a, int b) {\n    return a - b;\n  }\n}\n', 'Main.java': main('System.out.println(Calc.add(1, Integer.parseInt(args[0])));') });
  const cj = (...a) => spawnSync(process.execPath, [path.join(__dirname, '../../cli/cj.js'), 'run', ...a], { cwd: folder, encoding: 'utf8', input: '' });
  const one = cj('--json', 'java', 'Main.java', '2'), two = cj('--json', '--expect', '3', 'Main.java', '2');
  assert.equal(JSON.parse(one.stdout).status, 'ok', one.stderr); assert.deepEqual(JSON.parse(one.stdout).input, ['2']);
  const card = JSON.parse(two.stdout); assert.equal(card.status, 'wrong_output'); assert.deepEqual(at(card.born), ['Calc.java', 3]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['.journey', 'Calc.java', 'Main.java']);
});

test('a printed word is followed exactly: printf, a word in the line itself, the words behind the name', only, async () => {
  const t = main('double pay = part(12);\nint n = args.length;\nSystem.out.printf("%s costs %.2f (%d)%n", "tea", pay, n);', '  static double part(double p) { return p / 10; }\n');
  const [value, word, words] = await Promise.all(['tea costs 12.00 (0)', 'tea cost 1.20 (0)', 'tea costs 1.20 (3)'].map(expected => java(t, { expected, most: 0 })));
  assert.equal(value.card.born.line, 2); assert.deepEqual(value.card.bad.map(b => [b.name, b.value]), [['pay', '1.2']]);
  assert.equal(word.card.born.line, 6); assert.match(word.card.chain[0].why, /written in this line itself/); assert.deepEqual(word.card.bad, []);
  assert.match(words.card.chain.map(c => c.why).join(), /started without words behind its name/);
});
test('a check that is always the same: if (true), if (DEBUG)', only, async () => {
  const { all, card } = await java('public class Main {\n  static final boolean DEBUG = false;\n  public static void main(String[] args) {\n    int n = 3;\n    if (true) n = n + 1;\n    if (DEBUG) n = 100; else n = n * 2;\n    if (!DEBUG) throw new RuntimeException("n is " + n);\n  }\n}\n');
  assert.equal(card.status, 'stopped_itself'); assert.equal(card.stopped.line, 7);
  assert.match(JSON.stringify(all), /true/);
});
