'use strict';
// Folders with a space or a quote in the name, make files that use ../include, and files that were deleted after the run.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { write, temporary } = require('../helpers/try');
const { follow, openRun } = require('../../engine/session');

const CRASH = '#include <stdlib.h>\nint main(void) {\n  int *p = NULL;\n  return *p;\n}\n';

for (const name of ['my shop', "it's 100% ok, (new)"]) test(`a project in the folder "${name}"`, async () => {
  const cwd = write({ 'a.c': CRASH, 'sub/b.c': CRASH, 'sub/Makefile': 'b: b.o\n\t$(CC) -o $@ $^\n' }, path.join(temporary(), name));
  for (const o of [{ targets: ['a.c'], cwd }, { targets: ['./b'], cwd: path.join(cwd, 'sub') }]) {
    const { card } = await follow({ ...o, input: '' });
    assert.equal(card.status, 'crash'); assert.equal(card.stopped.line, 4); assert.equal(card.born.line, 3);
  }
});
test('the tool itself in a folder with a space', async () => {
  const root = path.resolve(__dirname, '../..'), tool = path.join(temporary(), 'my tools'), cwd = write({ 'b.c': CRASH, Makefile: 'b: b.o\n\t$(CC) -o $@ $^\n' });
  for (const f of ['cli', 'engine', 'recorder', 'viewer', 'package.json']) fs.cpSync(path.join(root, f), path.join(tool, f), { recursive: true });
  let out = '';
  try { execFileSync(process.execPath, [path.join(tool, 'cli/cj.js'), 'run', './b'], { cwd, encoding: 'utf8', input: '' }); } catch (e) { out = e.stdout; }
  assert.match(out, /CRASH/); assert.match(out, /b\.c:4/);
});
test('a Makefile that uses ../include', async () => {
  const cwd = write({ 'src/a.c': '#include "x.h"\nint main(void) {\n  return X;\n}\n', 'include/x.h': '#define X 0\n', 'src/Makefile': 'a: a.c ../include/x.h\n\t$(CC) -I../include -o a a.c\n' });
  execFileSync('git', ['init', '-q'], { cwd });
  assert.equal((await follow({ targets: ['./a'], cwd: path.join(cwd, 'src'), input: '' })).card.status, 'ok');
  assert.deepEqual(fs.readdirSync(path.join(cwd, 'include')), ['x.h']);
});
test('old recordings are deleted: more than ten, or older than a week', async () => {
  const cwd = write({ 'a.c': CRASH }), runs = path.join(cwd, '.journey/runs'), names = () => fs.readdirSync(runs);
  await follow({ targets: ['a.c'], cwd, input: '', deep: false });
  const [first] = names(), old = new Date(Date.now() - 8 * 86400e3);
  fs.utimesSync(path.join(runs, first, 'run.json'), old, old);
  await follow({ targets: ['a.c'], cwd, input: '', deep: false });
  assert.equal(names().length, 1); assert.ok(!names().includes(first) || names()[0] !== first);
});
test('a saved run can be opened when the file is gone', async () => {
  const cwd = write({ 'a.c': CRASH }), { folder } = await follow({ targets: ['a.c'], cwd, input: '' });
  fs.rmSync(path.join(cwd, 'a.c'));
  const r = openRun(folder);
  assert.equal(r.journey.steps.at(-1).line, 4);
});
