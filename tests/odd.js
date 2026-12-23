'use strict';
// Unusual but (mostly) healthy programs: threads, fork, signals, longjmp, a changed stdout, wide letters ...
// 1. Does the program still do the same when we record it?  2. Is there no false alarm?
// 3. Is every value that we calculate the one that the program really read?  4. Does every question of the screen have an answer?
// The first lines of a program can hold "// args: ..." and "// input: ..."
//   node tests/odd.js [names]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFile } = require('child_process');
const { run } = require('../engine/run');
const { Journey } = require('../engine/journey');
const { makeCard } = require('../engine/card');
const { splitWords } = require('../engine/command');
const { inParallel, build } = require('./bugs');
const { values, questions, riddles } = require('./helpers/examine');

const folder = path.join(__dirname, 'odd'), input = path.join(folder, 'in.txt');
const EXPECTED = { asserts: 'stopped_itself', threads: 'crash', hash_overflow: 'too_big' };                       // all others: ok

async function one(file, work) {
  const name = path.basename(file).replace(/\.\w+$/, ''), here = path.join(work, name), text = fs.readFileSync(file, 'utf8');
  const args = splitWords((/^\/\/ args: (.*)$/m.exec(text) || [, ''])[1]).map(a => (a === 'IN' ? input : a)), typed = (/^\/\/ input: (.*)$/m.exec(text) || [, ''])[1].replace(/\\n/g, '\n');
  const plus = /\.cpp$/.test(file) ? ['-std=c++20'] : [];
  fs.mkdirSync(here, { recursive: true });
  try {
    const program = path.join(here, 'p'), plain = path.join(here, 'plain');
    await build(file, program, plus);
    await new Promise((ok, no) => execFile(plus.length ? 'clang++' : 'clang', ['-w', '-O0', ...plus, '-o', plain, file, '-lm', '-lpthread'], e => (e ? no(e) : ok())));
    const want = spawnSync(plain, args, { timeout: 8000, input: typed, maxBuffer: 1 << 28, argv0: './p' });
    const r = await run({ program, args, folder: path.join(here, 'run'), cwd: here, name: './p', input: typed, seconds: 10, events: 1 << 19 });
    const t = performance.now(), journey = new Journey(program, r.recording), card = makeCard(journey, r), ms = Math.round(performance.now() - t);
    const good = EXPECTED[name] || 'ok', out = want.stdout.toString(), same = r.stdout === out.slice(0, r.stdout.length) && (r.stdout.length === out.length || out.length > 4e6) && (good !== 'ok' || r.stderr === want.stderr.toString()), sameCode = r.code === (want.status || 0) || good === 'crash';
    const problems = [...values(journey), ...questions({ about: { name, args, root: here, date: '' }, card, journey, stdout: r.stdout, stderr: r.stderr, folder: here })];
    return { name, pass: same && sameCode && card.status === good && !problems.length, problems, same, sameCode, status: card.status, good, why: card.why || '', ms, riddles: riddles(journey) };
  } catch (e) { return { name, pass: false, status: 'FAILED ' + e.stack.split('\n').slice(0, 3).join(' '), why: '' }; }
}

async function odd(only = [], jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2)) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-odd-'));
  try { return await inParallel(fs.readdirSync(folder).filter(f => /\.(c|cpp)$/.test(f) && (!only.length || only.includes(f.replace(/\.\w+$/, '')))), jobs, f => one(path.join(folder, f), work)); } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
module.exports = { odd };

if (require.main === module) odd(process.argv.slice(2).filter(a => !a.startsWith('--'))).then(all => {
  for (const x of all) console.log(`${x.pass ? 'ok  ' : 'BAD '} ${x.name.padEnd(14)} output ${x.same ? 'the same' : 'DIFFERENT'}, exit code ${x.sameCode ? 'the same' : 'DIFFERENT'}, card: ${x.status} ${x.why} (${x.ms} ms to read)${process.argv.includes('--riddles') && (x.riddles || []).length ? '\n       changed by code that we cannot see: ' + x.riddles.join('; ') : ''}${(x.problems || []).map(p => '\n       ' + p).join('')}`);
  process.exitCode = all.every(x => x.pass) ? 0 : 1;
  console.log(`${all.filter(x => x.pass).length} of ${all.length} as expected`);
});
