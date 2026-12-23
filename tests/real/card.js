'use strict';
// Does the card find bugs in real programs? For every case the right line was fixed BEFORE the first run.
//   node tests/real/card.js [names, or set1 to set4] [--card]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cases, prepare, setUp, compile, command } = require('./programs');
const { inParallel } = require('../bugs');
const { run } = require('../../engine/run');
const { Journey } = require('../../engine/journey');
const { makeCard } = require('../../engine/card');

async function one(c, base) {
  try {
    const s = await setUp(c, base), program = path.join(s.work, 'p');
    await compile(s.code, program, base.include);
    const r = await run({ program, args: c.args, folder: path.join(s.work, 'run'), cwd: s.work, input: '', seconds: Number(process.env.SECONDS) || 12 });
    const t = performance.now(), card = makeCard(new Journey(program, r.recording), { ...r, expected: s.expected }), ms = Math.round(performance.now() - t);
    if (!c.right) {                                            // a healthy program: no false alarm, and it must do the same as without us
      const files = c.args.filter(a => /^o\./.test(a)), ours = files.map(f => fs.readFileSync(path.join(s.work, f), 'utf8')), out = await command(s.plain, c.args, { cwd: s.work, must: false });
      const same = files.length ? files.every((f, i) => fs.readFileSync(path.join(s.work, f), 'utf8') === ours[i]) : out === r.stdout;
      return { ...c, result: card.status === 'ok' && same ? 'clean' : 'FALSE ALARM', card, ms, seconds: r.seconds, right: 0 };
    }
    const here = x => (x && x.file === s.file ? x.line : 0), lines = [...card.chain.map(here), here(card.stopped)], born = here(card.born);
    return { ...c, right: s.right, born, result: born === s.right ? 'first' : lines.includes(s.right) ? 'on card' : card.more.some(x => here(x) === s.right) ? 'further' : 'missed', lines: new Set(lines).size, card, ms, seconds: r.seconds };
  } catch (e) { return { ...c, result: 'FAILED', card: { status: e.stack.split('\n').slice(0, 3).join(' ') } }; }
}

async function real(names = []) {
  const base = await prepare();
  if (!base) return null;
  try { return await inParallel(cases.filter(c => !names.length || names.includes(c.name) || names.includes('set' + c.set)), Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2), c => one(c, base)); } finally { fs.rmSync(base.folder, { recursive: true, force: true }); }
}
module.exports = { real };

if (require.main === module) real(process.argv.slice(2).filter(a => !a.startsWith('--'))).then(all => {
  if (!all) { console.log('No fitting kernel sources on this computer. Set KERNEL=/path/to/linux (the cases were written for the scripts/ folder of Linux 6.17).'); return; }
  for (const x of all) console.log(`${x.name.padEnd(18)} ${x.result.padEnd(8)} right line ${String(x.right || '').padStart(4)}, card says ${x.born || ''}   ${x.card.status}: ${(x.card.why || '').slice(0, 80)}  (${(x.seconds * 1000).toFixed(0)} ms run, ${x.ms} ms read, ${x.lines || 0} lines)`);
  if (process.argv.includes('--card')) for (const x of all) console.log('\n' + x.name + ' (right: ' + x.right + ') ' + require('../helpers/show')(x.card));
  const n = w => all.filter(x => x.result === w).length;
  console.log(`right line first ${n('first')}, on the card ${n('on card')}, further back ${n('further')}, missed ${n('missed')}, failed ${n('FAILED')}. Healthy programs: ${n('clean')} clean, ${n('FALSE ALARM')} false alarms`);
});
