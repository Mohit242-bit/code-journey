'use strict';
// "It worked before my change": the program before the change against the program with the planted bug, same input.
// Does the first difference show the right line?   node tests/real/compare.js [names, or set1 …]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cases, prepare, setUp, compile } = require('./programs');
const { inParallel } = require('../bugs');
const { run } = require('../../engine/run');
const { Journey } = require('../../engine/journey');
const { makeCard } = require('../../engine/card');
const { compareRuns } = require('../../engine/compare');
const source = require('../../engine/source');

async function one(c, base) {
  try {
    if (!c.edits.length) return null;                          // a real mistake that was always there: there is no older version
    const s = await setUp(c, base), side = async (name, folder) => {
      const program = path.join(s.work, 'p-' + name);
      await compile(folder, program, base.include);
      const r = await run({ program, args: c.args, folder: path.join(s.work, 'run-' + name), cwd: s.work, input: '', seconds: 5, first: true, events: 1 << 21 });
      source.forget();
      const journey = new Journey(program, r.recording), sources = {};
      for (const f of journey.files) sources[f] = fs.readFileSync(f, 'utf8');
      return { journey, sources, stdout: r.stdout, card: makeCard(journey, r), about: { root: folder, args: c.args } };
    };
    const a = await side('old', s.old), b = await side('new', s.code);
    // the two folders have different names: give both sides the same names, as the real tool does
    const same = x => { const f = p => p && p.replace(s.old + '/', s.code + '/'); x.sources = Object.fromEntries(Object.entries(x.sources).map(([k, v]) => [f(k), v])); for (const p of x.journey.places) p.file = f(p.file); for (const q of x.journey.steps) q.file = f(q.file); for (const q of x.journey.calls) q.file = f(q.file); for (const l of x.journey.loops) l.file = f(l.file); x.journey.files = new Set([...x.journey.files].map(f)); x.about.root = s.code; };
    const again = await side('again', s.old);
    same(a); same(again);
    const t = performance.now();
    const r = compareRuns(a, b, { labels: ['before', 'now'], mode: 'before', again }), ms = Math.round(performance.now() - t), d = r.list[r.first], file = path.basename(s.file), lines = x => [x && x.b, x && x.b && x.b.next, x && x.a && !x.b && x.a.next].filter(p => p && path.basename(p.file) === file).map(p => p.line);
    const first = [d && d.at && path.basename(d.at.file) === file && !d.at.old ? d.at.line : 0, ...lines(d)].filter(Boolean), near = first.some(l => Math.abs(l - s.right) <= 3), later = r.list.some(x => lines(x).includes(s.right));
    return { ...c, right: s.right, first, ms, result: !d ? 'no difference' : first.includes(s.right) ? 'right line' : near ? 'beside it' : later ? 'later' : 'other line', short: r.short, card: b.card, d };
  } catch (e) { return { ...c, result: 'FAILED', first: [], card: {}, error: e.stack.split('\n').slice(0, 4).join(' ') }; }
}
async function real(names = []) {
  const base = await prepare();
  if (!base) return null;
  try { return (await inParallel(cases.filter(c => c.right && (!names.length || names.includes(c.name) || names.includes('set' + c.set))), Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2), c => one(c, base))).filter(Boolean); } finally { fs.rmSync(base.folder, { recursive: true, force: true }); }
}
module.exports = { real };
if (require.main === module) real(process.argv.slice(2)).then(all => {
  if (!all) { console.log('No fitting kernel sources on this computer.'); return; }
  for (const x of all) console.log(`${x.name.padEnd(20)} ${x.result.padEnd(14)} right line ${String(x.right || '').padStart(4)}, first difference ${x.first.join(' then ').padEnd(12)} ${x.ms || ''} ms${x.short ? ' (long run)' : ''}${x.error || ''}`);
  const n = w => all.filter(x => x.result === w).length;
  console.log(`${all.length} bugs: right line ${n('right line')}, up to 3 lines beside it ${n('beside it')}, in the list but later ${n('later')}, another line ${n('other line')}, no difference ${n('no difference')}, failed ${n('FAILED')}`);
});
