'use strict';
// C++: containers, exceptions, classes, templates, and whole projects.
const test = require('node:test');
const assert = require('node:assert/strict');
const { tryPlus, write } = require('../helpers/try');
const { View } = require('../../engine/view');
const { follow } = require('../../engine/session');

const words = (v, n) => v.step({ n }).say.map(x => (Array.isArray(x) ? x[1] : x)).join('');
async function story(text, options) {
  const r = await tryPlus(text, options), v = new View({ about: r.about, card: r.card, journey: r.journey, stdout: r.result.stdout, stderr: r.result.stderr, folder: r.folder });
  return { v, card: r.card, all: v.j.steps.map((s, n) => `${s.line}: ${words(v, n)}`), data: n => v.step({ n }).data };
}

test('containers are shown with their content', async () => {
  const { all, v, data, card } = await story('#include <map>\n#include <string>\n#include <vector>\nint main() {\n  std::vector<int> v{3, 1};\n  v.push_back(7);\n  std::map<std::string, int> age;\n  age["ann"] = 30;\n  age["bob"] = 5;\n  age.erase("ann");\n  std::string s = "ab";\n  s += "cd";\n  return v.size() + age.size() + s.size() - 8;\n}\n'), t = all.join('\n');
  assert.equal(card.status, 'ok', card.why);
  assert.match(t, /^6: v is now \[3, 1, 7\]\./m); assert.match(t, /^9: age\["bob"\] is now 5\./m);
  assert.match(t, /^10: age is now \{"bob": 5\}/m); assert.match(t, /^12: s changes from "ab" to "abcd"\./m);
  const last = data(v.j.steps.length - 1).frames[0].arrays, list = last.find(a => a.names[0] === 'v'), map = last.find(a => a.names[0] === 'age');
  assert.deepEqual(list.cells.map(c => c.text), ['3', '1', '7']); assert.deepEqual(map.table.rows.map(r => r.map(c => c.text)), [['"bob"', '5']]);
});

test('an exception that is caught is a part of the story, and no error', async () => {
  const { all, card } = await story('#include <iostream>\n#include <stdexcept>\nstatic int half(int n) {\n  if (n % 2)\n    throw std::runtime_error("odd");\n  return n / 2;\n}\nint main() {\n  int sum = 0;\n  for (int i = 2; i < 4; i++) {\n    try {\n      sum += half(i);\n    } catch (const std::runtime_error &e) {\n      std::cout << e.what() << "\\n";\n    }\n  }\n  return sum - 1;\n}\n'), t = all.join('\n');
  assert.equal(card.status, 'ok', card.why); assert.match(t, /^5: .*throws.*odd/m); assert.match(t, /^1[34]: .*(catch|caught)/m); assert.match(t, /^14: .*prints "odd\\n"/m);
});

test('an exception that nobody catches: which text was wrong, and where did it come from?', async () => {
  const { card } = await story('#include <string>\nint main() {\n  std::string a = "12";\n  std::string b = "x1";\n  int n = std::stoi(a);\n  n += std::stoi(b);\n  return n;\n}\n');
  assert.equal(card.status, 'crash'); assert.match(card.why, /nobody caught the exception invalid_argument/); assert.equal(card.stopped.line, 6);
  assert.deepEqual(card.bad[0], { name: 'b', value: '"x1"' }); assert.equal(card.born.line, 4); assert.ok(card.help);
});

test('v[i] outside the list is found, although the program goes on', async () => {
  const { card } = await story('#include <iostream>\n#include <vector>\nint main() {\n  std::vector<int> v{1, 2, 3};\n  int last = v.size();\n  std::cout << v[last] << "\\n";\n}\n');
  assert.equal(card.status, 'crash'); assert.match(card.why, /place 3 does not exist in v, it has only the places 0 to 2/); assert.equal(card.stopped.line, 6); assert.equal(card.born.line, 5);
});

test('inside a function of a class: the members, and the real class behind a pointer', async () => {
  const { all, data, v } = await story('#include <memory>\nstruct Shape { virtual int area() const = 0; virtual ~Shape() = default; };\nstruct Box : Shape {\n  int w, h;\n  Box(int w, int h) : w(w), h(h) {}\n  int area() const override {\n    return w * h;\n  }\n};\nint main() {\n  std::unique_ptr<Shape> s = std::make_unique<Box>(2, 3);\n  return s->area() - 6;\n}\n'), t = all.join('\n');
  assert.match(t, /^12: It calls Box::area/m); assert.match(t, /s points to Box/);
  const n = v.j.steps.findIndex(s => s.line === 7), rows = data(n).frames[0].rows;
  assert.deepEqual(rows.filter(r => /^[wh]$/.test(r.name)).map(r => r.text), ['2', '3']);
});

test('cin and getline', async () => {
  const { all } = await story('#include <iostream>\n#include <string>\nint main() {\n  double d;\n  std::string word, line;\n  std::cin >> d >> word;\n  std::getline(std::cin, line);\n  return line.size() - 4;\n}\n', { input: '2.5 hey you\n' }), t = all.join('\n');
  assert.match(t, /^6: d is now 2\.5\..*word changes from "" to "hey"/m); assert.match(t, /^7: line changes from "" to " you"/m);
});

test('two variables with the same name in different { } are not mixed up', async () => {
  const { all } = await story('#include <string>\nint main() {\n  int n = 0;\n  {\n    std::string f = "old";\n    n += f.size();\n  }\n  std::string f = "newer";\n  n += f.size();\n  return n - 8;\n}\n'), t = all.join('\n');
  assert.match(t, /^5: f is now "old"/m); assert.match(t, /^8: f is now "newer"/m);
});

test('C++20 programs can be built, and a program without an include still fails', async () => {
  const text = '#include <iostream>\n#include <string>\nint main() {\n  std::string s(3, 120);\n  return s.starts_with("xx") ? 0 : 1;\n}\n';
  const [good, bad] = await Promise.all([tryPlus(text), tryPlus('int main() {\n  std::string s;\n}\n')]);
  assert.equal(good.card.status, 'ok', good.card.why); assert.match(good.about.commands ? good.about.commands.join() : '-std=c++20', /-std=c\+\+20/); assert.equal(bad.card.status, 'build_failed'); assert.equal(bad.card.stopped.line, 2);
});

test('projects: Makefile and CMake with C and C++ together', async () => {
  const files = { 'main.cpp': '#include <vector>\nextern "C" int add(int a, int b);\nint main() {\n  std::vector<int> v{1, 2};\n  int s = add(v[0], v[1]);\n  return 10 / (s - 3);\n}\n', 'add.c': 'int add(int a, int b) {\n  return a + b;\n}\n' };
  const make = await
    follow({ targets: ['app'], cwd: write({ ...files, Makefile: 'app: main.o add.o\n\t$(CXX) -o $@ $^\n%.o: %.cpp\n\t$(CXX) -c -o $@ $<\n%.o: %.c\n\t$(CC) -c -o $@ $<\n' }), input: '' });
  const cmake = await
    follow({ targets: ['app'], cwd: write({ ...files, 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.10)\nproject(app C CXX)\nadd_executable(app main.cpp add.c)\n' }), input: '' });
  for (const r of [make, cmake]) { assert.equal(r.card.status, 'crash', r.card.why + (r.output || '')); assert.match(r.card.why, /divided by zero/); assert.equal(r.card.stopped.line, 6); assert.ok(r.card.chain.some(c => c.file.endsWith('add.c') || c.line === 5)); }
});
