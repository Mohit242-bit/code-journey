'use strict';
// The score: 57 small programs, each with one planted bug. Each program is built and run ONCE.
// The right line has the mark CAUSE. The engine never looks at this mark.
//   node tests/bugs.js            only the score
//   node tests/bugs.js --all      one line for every program
//   node tests/bugs.js set2 b_x   only this set, only this program
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { run } = require('../engine/run');
const { Journey } = require('../engine/journey');
const { makeCard } = require('../engine/card');

const root = path.resolve(__dirname, '..'), wrapper = path.join(root, 'recorder/cj-cc'), C = /\.c(pp)?$/;

const build = (file, to, flags = []) => new Promise((ok, no) => execFile(/\.cpp$/.test(file) ? wrapper.replace(/cj-cc$/, 'cj-c++') : wrapper, ['-o', to, ...flags, file], (e, _, err) => (e ? no(new Error(err.slice(0, 300))) : ok())));

async function one(file, work) {
  const name = path.basename(file).replace(C, ''), folder = path.join(work, name), text = fs.readFileSync(file, 'utf8'), first = text.split('\n')[0];
  const right = text.split('\n').findIndex(l => l.includes('/*CAUSE*/')) + 1;
  const input = (/IN (\S+)/.exec(first) || [])[1], expected = (/OUT (\S+)/.exec(first) || [])[1];
  fs.mkdirSync(folder, { recursive: true });
  try {
    const program = path.join(folder, 'p');
    await build(file, program);
    const r = await run({ program, folder: path.join(folder, 'run'), cwd: folder, input: (input || '') + '\n', seconds: C.exec(file)[1] ? 5 : 2, events: 1 << 18 });
    const card = makeCard(new Journey(program, r.recording), { ...r, expected });
    const lines = [...card.chain.map(c => c.line), card.stopped && card.stopped.line], born = card.born && card.born.line;
    return { name, right, born, result: born === right ? 'first' : lines.includes(right) ? 'on card' : card.more.some(x => x.line === right) ? 'further' : 'missed', card };
  } catch (e) { return { name, right, born: 0, result: 'FAILED', card: { status: e.stack.split('\n').slice(0, 3).join(' ') } }; }
}

async function inParallel(list, jobs, work) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: jobs }, async () => { while (next < list.length) { const i = next++; out[i] = await work(list[i]); } }));
  return out;
}

const SETS = ['set1', 'set2', 'set3', 'set4', 'cpp1'];
async function score({ sets = SETS, only = [], jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2) } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-bugs-')), out = {};
  try {
    fs.writeFileSync(path.join(work, 'first.c'), 'int main(void) { return 0; }\n');
    await build(path.join(work, 'first.c'), path.join(work, 'first'));                    // builds the recorder once, before the parallel part
    if (sets.some(s => s.startsWith('cpp'))) { fs.writeFileSync(path.join(work, 'first.cpp'), 'int main() { return 0; }\n'); await build(path.join(work, 'first.cpp'), path.join(work, 'first')); }
    for (const set of sets) {
      const files = fs.readdirSync(path.join(__dirname, 'bugs', set)).filter(f => C.test(f) && (!only.length || only.includes(f.replace(C, ''))));
      out[set] = await inParallel(files, jobs, f => one(path.join(__dirname, 'bugs', set, f), path.join(work, set)));
    }
  } finally { if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true }); else console.log('working folder:', work); }
  return out;
}

module.exports = { score, inParallel, build };

if (require.main === module) {
  const words = process.argv.slice(2).filter(a => !a.startsWith('--')), isSet = w => /^(set|cpp)\d$/.test(w), sets = words.filter(isSet), only = words.filter(w => !isSet(w));
  score({ sets: sets.length ? sets : undefined, only }).then(result => {
    const count = (l, what) => l.filter(x => x.result === what).length, all = Object.values(result).flat();
    if (process.argv.includes('--all') || only.length) for (const x of all) console.log(`${x.name.padEnd(18)} ${x.result.padEnd(8)} right line ${String(x.right).padStart(3)}, card says ${x.born}   ${x.card.status}: ${(x.card.why || '').slice(0, 70)}`);
    if (process.argv.includes('--card')) for (const x of all) console.log('\n' + x.name + ' (right: ' + x.right + ') ' + require('./helpers/show')(x.card));
    console.log('set    programs  right line first  on the card  further back  missed');
    for (const [set, l] of [...Object.entries(result), ['all', all]]) console.log(`${set.padEnd(8)}${String(l.length).padStart(5)}${String(count(l, 'first')).padStart(15)}${String(count(l, 'on card')).padStart(15)}${String(count(l, 'further')).padStart(14)}${String(count(l, 'missed') + count(l, 'FAILED')).padStart(9)}`);
  });
}
