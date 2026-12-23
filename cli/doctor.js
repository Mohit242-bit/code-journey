'use strict';
// cj doctor: is everything here that the tool needs? It really builds and records a tiny program.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { findClang, WRAPPER, detect } = require('../engine/build');
const { LANGUAGES } = require('../engine/tape/languages');
const { followTape } = require('../engine/tape/session');
const { run } = require('../engine/run');
const { Journey } = require('../engine/journey');
const { c } = require('./print');

async function doctor() {
  let bad = 0;
  const say = (good, text, fix) => { if (good === false) bad++; console.log(`  ${good ? c.green('ok ') : good === null ? c.yellow('-  ') : c.red('no ')} ${text}`); if (!good && fix) console.log(`      ${fix}`); };
  say(os.platform() === 'linux', `Linux (${os.platform()})`, 'This version works on Linux only. On Windows you can use WSL.');
  say(os.arch() === 'x64' ? true : null, `Processor ${os.arch()}`, 'Tested only on 64-bit Intel and AMD processors.');
  say(Number(process.versions.node.split('.')[0]) >= 18, `Node ${process.versions.node}`, 'Please install Node 18 or newer.');
  const clang = findClang();
  say(clang ? true : null, clang ? `C and C++: clang ${clang.version}` : 'C and C++: clang 14 or newer was not found', 'Only needed for C and C++. On Ubuntu or Debian: sudo apt install clang');
  if (clang) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-doctor-')), file = path.join(work, 'try.c');
    fs.writeFileSync(file, '#include <stdio.h>\nint main(void) {\n  int sum = 0;\n  for (int i = 1; i <= 3; i++) sum += i;\n  printf("%d\\n", sum);\n  return 0;\n}\n');
    try {
      for (const [checks, name] of [['', 'Record a small program'], ['memory', 'Second check (values that were never set)']]) {
        const program = path.join(work, 'try' + checks), b = spawnSync(WRAPPER, ['-o', program, file], { env: { ...process.env, CJ_CHECKS: checks, CJ_CLANG: clang.name } });
        if (b.status) { say(false, 'C: ' + name.toLowerCase(), String(b.stderr).split('\n')[0]); continue; }
        const r = await run({ program, folder: path.join(work, 'run' + checks), input: '' }), good = r.stdout === '6\n' && (checks || (r.recording && new Journey(program, r.recording).loops.length === 1));
        say(!!good, 'C: ' + name.toLowerCase(), `The program printed ${JSON.stringify(r.stdout)} ${r.stderr.split('\n')[0]}`);
      }
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  }
  for (const l of Object.values(LANGUAGES)) {
    const tool = l.find(process.cwd()), work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-doctor-'));
    if (!tool) { say(null, `${l.name} was not found`, `Only needed for ${l.name}. ${l.missing}`); continue; }
    try {
      const [name, text] = l.tiny, file = path.join(work, name);
      fs.writeFileSync(file, text);
      const project = { ...detect([file], work), tool }, folder = path.join(work, 'run');
      fs.mkdirSync(folder);
      const r = await followTape({ input: '' }, project, { args: [], cwd: work, root: work }, folder);
      say(!!r.card && r.card.status === 'ok' && r.result.stdout === '6\n' && r.journey.loops.length === 1, `${l.name} ${tool.version}: record a small program`, r.card ? r.card.why : r.result.stderr.split('\n')[0]);
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  }
  for (const [tool, why] of [['make', 'projects with a Makefile'], ['cmake', 'projects with a CMakeLists.txt'], ['git', 'comparing with your last version']]) {
    const v = spawnSync(tool, ['--version']);
    say(v.status === 0 ? true : null, `${tool} (for ${why})`, `Only needed for ${why}.`);
  }
  console.log(bad ? `\n  ${bad} ${bad === 1 ? 'thing is' : 'things are'} missing.` : '\n  Everything is ready.');
  return bad ? 1 : 0;
}
module.exports = { doctor };
