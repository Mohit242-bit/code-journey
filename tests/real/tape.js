'use strict';
// Does the card find bugs in real Python, JavaScript and Java programs? See tape-cases.js.
//   node tests/real/tape.js [names, a, b, healthy] [--card] [--compare]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { PROGRAMS, cases } = require('./tape-cases');
const { inParallel } = require('../bugs');
const { follow } = require('../../engine/session');
const { compareRuns } = require('../../engine/compare');
const { LANGUAGES } = require('../../engine/tape/languages');

const STARTER = { python: () => LANGUAGES.python.find().program, javascript: () => LANGUAGES.javascript.find().program };
const command = (program, args, cwd) => new Promise(ok => execFile(program, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }, (e, out) => ok(out)));

/** The folder of this library on this computer, or null */
const home = p => p.where.find(w => Object.keys(p.copy).every(f => fs.existsSync(path.join(w, f)))) || null;

/** Copies the library and our small program into a new folder. Gives back the folder. */
function lay(name, to) {
  const p = PROGRAMS[name], from = home(p);
  for (const [f, place] of Object.entries(p.copy)) fs.cpSync(path.join(from, f), path.join(to, place), { recursive: true, dereference: true, filter: f => !/__pycache__|\.journey/.test(f) });
  fs.mkdirSync(path.dirname(path.join(to, p.main)), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'tape', p.from || p.main), path.join(to, p.main));
  return to;
}
/** Plants the bug. Gives back the right line. */
function plant(c, folder) {
  const file = path.join(folder, c.file), text = fs.readFileSync(file, 'utf8'), at = text.indexOf(c.old);
  if (at < 0) return null;                                     // another version of this library
  const now = text.slice(0, at) + c.now + text.slice(at + c.old.length), inside = c.now.indexOf(c.right.trim());
  fs.writeFileSync(file, now);
  return { file, line: now.slice(0, at + inside).split('\n').length };
}

async function real({ names = [], quiet = true, compare = false } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-real-tape-')), healthy = {}, results = [];
  const wanted = cases.filter(c => home(PROGRAMS[c.program]) && LANGUAGES[PROGRAMS[c.program].language].find('/') && (!names.length || names.includes(c.name) || names.includes(c.set) || names.includes(c.program)));
  const jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2);
  try {
    const programs = names.includes('healthy') ? Object.keys(PROGRAMS).filter(p => home(PROGRAMS[p])) : [...new Set(wanted.map(c => c.program))];
    await inParallel(programs, jobs, async name => {           // the healthy program: no false alarm, and the same output as without us
      const p = PROGRAMS[name], cwd = lay(name, path.join(base, name)), t = Date.now(), r = await follow({ targets: [p.main], args: [], cwd, seconds: 40, input: '' });
      const plain = STARTER[p.language] ? await command(STARTER[p.language](), [p.main], cwd) : r.result.stdout;
      healthy[name] = plain;
      results.push({ name, program: name, result: r.card && r.card.status === 'ok' && r.result.stdout === plain ? 'clean' : 'FALSE ALARM', card: r.card, ms: Date.now() - t, steps: r.journey ? r.journey.steps.length : 0 });
    });
    const good = {};                                           // the healthy program, two times: what is different then is different in every run
    if (compare) await inParallel(wanted, jobs, async c => {   // "it worked before my change": does the first difference show the right line?
      try {
        const p = PROGRAMS[c.program], cwd = lay(c.program, path.join(base, c.name)), right = plant(c, cwd), go = async at => { const r = await follow({ targets: [p.main], args: [], cwd: at, seconds: 40, input: '', first: true, steady: true, deep: false }); return { ...r, sources: JSON.parse(fs.readFileSync(path.join(r.folder, 'sources.json'), 'utf8')), stdout: r.result.stdout }; };
        if (!right) return results.push({ ...c, result: 'other version' });
        const at0 = path.join(base, c.program), [a, again] = await (good[c.program] = good[c.program] || go(at0).then(async x => [x, await go(at0)])), b = await go(cwd), t = Date.now(), r = compareRuns(a, b, { labels: ['before', 'now'], mode: 'before', again }), ms = Date.now() - t, d = r.list[r.first];
        const at = x => (x && c.file.endsWith(x.file) ? x.line : 0), lines = x => [at(x.b), at(x.b && x.b.next), x.at.old ? 0 : at(x.at)].filter(Boolean), first = d ? lines(d) : [];
        const say = { ...c, line: right.line, d, ms, result: !d ? 'no difference' : first.includes(right.line) ? 'first' : first.some(l => Math.abs(l - right.line) <= 3) ? 'on card' : r.list.some(x => lines(x).includes(right.line)) ? 'further' : 'missed' };
        results.push(say);
        if (!quiet) console.log(`${c.set} ${c.name.padEnd(15)} ${say.result.padEnd(13)} right ${path.basename(c.file)}:${right.line}, first difference ${d ? path.basename(d.at.file) + ':' + d.at.line : '-'}  ${d && d.a && d.a.value !== undefined ? `${d.a.name}: ${d.a.value} / ${d.b && d.b.value}` : ''}  (${ms} ms)`.slice(0, 260));
      } catch (e) { results.push({ ...c, result: 'FAILED', error: e.stack }); if (!quiet) console.log(c.name, 'FAILED', e.stack.split('\n').slice(0, 3).join(' ')); }
    });
    else if (!names.includes('healthy')) await inParallel(wanted, jobs, async c => {
      try {
        const p = PROGRAMS[c.program], cwd = lay(c.program, path.join(base, c.name)), right = plant(c, cwd);
        if (!right) return results.push({ ...c, result: 'other version' });
        const t = Date.now(), r = await follow({ targets: [p.main], args: [], cwd, seconds: 40, input: '', expected: healthy[c.program] }), card = r.card, ms = Date.now() - t;
        const here = x => !!x && x.file === right.file && x.line === right.line, shown = [...card.chain, card.stopped];
        const say = { ...c, line: right.line, card, ms, places: shown.length, kind: card.status, journey: null };
        say.result = card.status === 'ok' ? 'NOT WRONG' : here(card.born) ? 'first' : shown.some(here) ? 'on card' : (card.more || []).some(here) ? 'further' : 'missed';
        results.push(say);
        if (!quiet) console.log(`${c.set} ${c.name.padEnd(15)} ${say.result.padEnd(8)} right ${path.basename(right.file)}:${right.line}, star ${card.born ? path.basename(card.born.file) + ':' + card.born.line : '-'}   ${card.status}: ${String(card.why || '').slice(0, 90)}  (${ms} ms)`);
      } catch (e) { results.push({ ...c, result: 'FAILED', error: e.stack }); if (!quiet) console.log(c.name, 'FAILED', e.stack.split('\n').slice(0, 3).join(' ')); }
    });
    return results;
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
module.exports = { real, lay, plant, home };

if (require.main === module) real({ names: process.argv.slice(2).filter(a => !a.startsWith('--')), quiet: false, compare: process.argv.includes('--compare') }).then(all => {
  for (const x of all.filter(x => !x.set)) console.log(`healthy ${x.program.padEnd(12)} ${x.result}  ${x.steps} steps, ${x.ms} ms${x.result === 'clean' ? '' : '  ' + (x.card ? x.card.status + ': ' + x.card.why : '')}`);
  if (process.argv.includes('--card')) for (const x of all.filter(x => x.set && x.card)) console.log(`\n${x.name} (right: ${x.file}:${x.line}) ${require('../helpers/show')(x.card)}`);
  const list = all.filter(x => x.set), n = (w, l) => l.filter(x => x.result === w).length;
  for (const lang of ['python', 'javascript', 'java']) { const l = list.filter(x => PROGRAMS[x.program].language === lang); if (l.length) console.log(`${lang}: ${l.length} bugs. First: ${n('first', l)}, on the card: ${n('on card', l)}, further back: ${n('further', l)}, missed: ${n('missed', l)}, other: ${l.length - n('first', l) - n('on card', l) - n('further', l) - n('missed', l)}`); }
});
