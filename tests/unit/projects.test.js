'use strict';
// Real projects are built in many ways. All of these must build, run and be recorded without a change by the user.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { write } = require('../helpers/try');
const { follow, openRun } = require('../../engine/session');
const { View } = require('../../engine/view');

const MAIN = '#include <stdio.h>\nint add(int a, int b);\nint main(void) {\n  int s = add(2, 3);\n  printf("%d\\n", s);\n  return 0;\n}\n', ADD = 'int add(int a, int b) {\n  int sum = a + b;\n  return sum;\n}\n';
const go = (files, target = './prog', more = {}) => follow({ targets: [target].flat(), cwd: write({ 'main.c': MAIN, 'add.c': ADD, ...files }), input: '', seconds: 8, deep: false, ...more });
const sees = (r, fn) => r.journey.calls.some(c => c.fn === fn && c.own);

const MAKEFILES = {
  'gcc is written into the Makefile': 'prog: main.c add.c\n\tgcc -Wall -o prog main.c add.c\n',
  'options that only gcc knows': 'CFLAGS = -O2 -Werror -fanalyzer -Wlogical-op -fmax-errors=5 -flto\nprog: main.c add.c\n\t$(CC) $(CFLAGS) -o prog main.c add.c\n',
  'a static program': 'prog: main.c add.c\n\t$(CC) -static -o prog main.c add.c\n',
  'a program with a fixed place (-no-pie)': 'prog: main.c add.c\n\t$(CC) -fno-pie -no-pie -o prog main.c add.c\n',
  'a different check of the project itself': 'prog: main.c add.c\n\t$(CC) -fsanitize=thread -o prog main.c add.c\n',
  'a library in one file (.a)': 'prog: main.o libadd.a\n\t$(CC) -o prog main.o -L. -ladd\nlibadd.a: add.o\n\tar rcs $@ $^\n',
  'a shared library (.so)': 'prog: main.c libadd.so\n\t$(CC) -o prog main.c -L. -ladd\nlibadd.so: add.c\n\t$(CC) -shared -fPIC -o $@ add.c\n',
};
for (const [name, text] of Object.entries(MAKEFILES)) test(name, async () => {
  const r = await go({ Makefile: text });
  assert.equal(r.result.stdout, '5\n'); assert.equal(r.card.status, 'ok');
  assert.ok(sees(r, 'main'), 'main() is recorded'); assert.ok(sees(r, 'add'), 'add() is recorded');
});

test('CMake with its own compiler name', async () => {
  const r = await go({ 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.10)\nset(CMAKE_C_COMPILER gcc)\nproject(p C)\nadd_executable(prog main.c add.c)\n' });
  assert.ok(sees(r, 'add'));
});

test('a file beside main.c that is needed is built too, and the card says so', async () => {
  const r = await go({ 'other.c': 'int main(void) { return 1; }\n' }, 'main.c');
  assert.equal(r.result.stdout, '5\n'); assert.deepEqual(r.card.added, [{ file: 'add.c', name: 'add' }]);
});

test('options for the compiler', async () => {
  const r = await go({ 'main.c': '#include "n.h"\nint main(void) { return N - M; }\n', 'include/n.h': '#define N 4\n' }, ['main.c', '-Iinclude', '-DM=4']);
  assert.equal(r.card.status, 'ok'); assert.equal(r.result.code, 0);
});

test('a crash in a plug-in is followed back through the program, also when the run is opened again', async () => {
  const r = await go({
    'main.c': '#include <dlfcn.h>\n#include <stddef.h>\nint value = 7;\nint main(int argc, char **argv) {\n  int *p = argc > 5 ? &value : NULL;\n  void *lib = dlopen("./plug.so", RTLD_NOW);\n  int (*twice)(int *) = (int (*)(int *))dlsym(lib, "twice");\n  return twice(p);\n}\n',
    'plug.c': 'static int factor = 2;\nint twice(int *q) {\n  int v = *q;\n  return v * factor;\n}\n',
    Makefile: 'all: prog plug.so\nprog: main.c\n\t$(CC) -o prog main.c -ldl\nplug.so: plug.c\n\t$(CC) -shared -fPIC -o $@ plug.c\n',
  });
  for (const card of [r.card, openRun(r.folder).card]) {
    assert.equal(card.status, 'crash'); assert.equal(path.basename(card.stopped.file), 'plug.c'); assert.equal(card.stopped.line, 3);
    assert.equal(path.basename(card.born.file), 'main.c'); assert.equal(card.born.line, 5);
  }
  const v = new View(openRun(r.folder)), s = v.ask('step', { n: r.card.stopped.step });
  assert.equal(s.fn, 'twice'); assert.equal(s.file, 'plug.c');
});

test('wrong names get a helpful answer', async () => {
  const make = { Makefile: 'prog: main.c add.c\n\t$(CC) -o prog main.c add.c\n' };
  await assert.rejects(go(make, './prgo'), /does not make prgo\. It makes: prog/);
  await assert.rejects(go({}, 'mian.c'), /There is no file mian\.c\. Did you mean main\.c\?/);
  await assert.rejects(go({}, './nothing'), /There is no program \.\/nothing\. For example: cj run main\.c/);
  await assert.rejects(go({}, '.'), /is a folder/);
});

test('a folder where we may not write', { skip: process.getuid() === 0 }, async () => {
  const cwd = write({ 'main.c': 'int main(void) { return 0; }\n' });
  fs.chmodSync(cwd, 0o500);
  try { await assert.rejects(follow({ targets: ['main.c'], cwd, input: '' }), /may not write/); } finally { fs.chmodSync(cwd, 0o700); }
});

test('nothing stays behind when a run fails', async () => {
  const cwd = write({ 'main.c': MAIN, 'add.c': ADD, Makefile: 'CC = /usr/bin/true\nprog: main.c\n\t/bin/cp /bin/true prog\n' });
  await assert.rejects(follow({ targets: ['./prog'], cwd, input: '' }), /not built with my compiler/);
  assert.deepEqual(fs.readdirSync(path.join(cwd, '.journey/runs')), []);
});
