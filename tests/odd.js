'use strict';
// Unusual but (mostly) healthy programs: threads, fork, signals, longjmp ...
// 1. Does the program still do the same when we record it?  2. Is there no false alarm?
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFile } = require('child_process');
const { run } = require('../engine/run');
const { Journey } = require('../engine/journey');
const { makeCard } = require('../engine/card');
const { inParallel, build } = require('./bugs');

const folder = path.join(__dirname, 'odd'), input = path.join(folder, 'in.txt');
const EXPECTED = { asserts: 'stopped_itself', threads: 'crash' };                       // all others: ok

async function one(file, work) {
  const name = path.basename(file, '.c'), here = path.join(work, name);
  fs.mkdirSync(here, { recursive: true });
  try {
    const program = path.join(here, 'p'), plain = path.join(here, 'plain');
    await build(file, program);
    await new Promise((ok, no) => execFile('clang', ['-w', '-O0', '-o', plain, file, '-lm', '-lpthread'], e => (e ? no(e) : ok())));
    const want = spawnSync(plain, [input], { timeout: 5000, input: '' });
    const r = await run({ program, args: [input], folder: path.join(here, 'run'), cwd: here, input: '', seconds: 8, events: 1 << 18 });
    const t = performance.now(), card = makeCard(new Journey(program, r.recording), r), ms = Math.round(performance.now() - t);
    const good = EXPECTED[name] || 'ok', same = r.stdout === want.stdout.toString(), sameCode = r.code === (want.status || 0) || good === 'crash';
    return { name, pass: same && sameCode && card.status === good, same, sameCode, status: card.status, good, why: card.why || '', ms };
  } catch (e) { return { name, pass: false, status: 'FAILED ' + e.stack.split('\n').slice(0, 3).join(' '), why: '' }; }
}

async function odd(jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2)) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-odd-'));
  try { return await inParallel(fs.readdirSync(folder).filter(f => f.endsWith('.c')), jobs, f => one(path.join(folder, f), work)); } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
module.exports = { odd };

if (require.main === module) odd().then(all => {
  for (const x of all) console.log(`${x.pass ? 'ok  ' : 'BAD '} ${x.name.padEnd(12)} output ${x.same ? 'the same' : 'DIFFERENT'}, exit code ${x.sameCode ? 'the same' : 'DIFFERENT'}, card: ${x.status} ${x.why} (${x.ms} ms to read)`);
  console.log(`${all.filter(x => x.pass).length} of ${all.length} as expected`);
});
