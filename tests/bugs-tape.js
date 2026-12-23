'use strict';
// The score for Python and the other languages with objects: small programs, each with one planted bug. The right line has the mark CAUSE.
//   node tests/bugs-tape.js            only the score
//   node tests/bugs-tape.js --all      one line for every program
//   node tests/bugs-tape.js py1 unpack   only this set, only this program       --card   show the whole card
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detect } = require('../engine/build');
const { followTape } = require('../engine/tape/session');
const { LANGUAGES } = require('../engine/tape/languages');
const { inParallel } = require('./bugs');

const SETS = { py1: /\.py$/, py2: /\.py$/, js1: /\.js$/, js2: /\.js$/, java1: /\.java$/, java2: /\.java$/, py3: /\.py$/, js3: /\.js$/, java3: /\.java$/ };
const FLOOR = { py1: 24, py2: 16, py3: 8, js1: 42, js2: 22, js3: 9, java1: 33, java2: 22, java3: 8 };       // so often the right line came first when we last looked. Less is a step back: the test fails
const here = set => { const l = LANGUAGES[{ py: 'python', js: 'javascript', java: 'java' }[set.replace(/\d$/, '')]], ok = !!l.find(process.cwd()); if (!ok) console.log(`${set}: left out, because ${l.name} is not on this computer`); return ok; };
const word = (line, name) => { const m = new RegExp(name + ' ("(?:[^"\\\\]|\\\\.)*"|\\S+)').exec(line); return m ? (m[1][0] === '"' ? JSON.parse(m[1]) : m[1]) : undefined; };

async function one(file, work) {
  const name = path.basename(file).replace(/\.\w+$/, ''), folder = path.join(work, name), text = fs.readFileSync(file, 'utf8'), lines = text.split('\n'), marks = lines.flatMap((l, i) => (/(#|\/\/) CAUSE/.test(l) ? [i + 1] : []));       // two marks: something is missing between these two lines
  fs.mkdirSync(folder, { recursive: true });
  try {
    const copy = path.join(folder, path.basename(file));       // the engine never sees the mark
    fs.writeFileSync(copy, text.replace(/ *(#|\/\/) CAUSE/g, ''));
    const project = detect([copy], folder), about = { args: [], cwd: folder, root: folder };
    fs.mkdirSync(path.join(folder, 'run'));
    const r = await followTape({ input: (word(lines[0], 'IN') || '') + '\n', expected: word(lines[0], 'OUT'), seconds: 4, events: 400000 }, project, about, path.join(folder, 'run')), card = r.card;
    const all = [...card.chain.map(c => c.line), card.stopped && card.stopped.line], born = card.born && card.born.line, right = marks.includes(born) ? born : marks[0];
    return { name, right, born, result: born === right ? 'first' : marks.some(l => all.includes(l)) ? 'on card' : card.more.some(x => marks.includes(x.line)) ? 'further' : 'missed', card };
  } catch (e) { return { name, right: marks[0], born: 0, result: 'FAILED', card: { status: e.stack.split('\n').slice(0, 4).join(' '), chain: [], more: [] } }; }
}

async function score({ sets = Object.keys(SETS), only = [], jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2) } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-bugs-')), out = {};
  try {
    for (const set of sets) {
      const home = path.join(__dirname, 'bugs', set);
      if (!fs.existsSync(home)) continue;
      const files = fs.readdirSync(home).filter(f => SETS[set].test(f) && (!only.length || only.includes(f.replace(/\.\w+$/, ''))));
      out[set] = await inParallel(files, jobs, f => one(path.join(home, f), path.join(work, set)));
    }
  } finally { if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true }); else console.log('working folder:', work); }
  return out;
}
module.exports = { score, SETS, word };

if (require.main === module) {
  const words = process.argv.slice(2).filter(a => !a.startsWith('--')), sets = words.filter(w => SETS[w]), only = words.filter(w => !SETS[w]);
  score({ sets: sets.length ? sets : Object.keys(SETS).filter(here), only }).then(result => {
    for (const [set, list] of Object.entries(result)) {
      const count = {};
      for (const x of list) {
        count[x.result] = (count[x.result] || 0) + 1;
        if (process.argv.includes('--all')) console.log(`${x.result.padEnd(8)} ${x.name.padEnd(18)} right ${String(x.right).padStart(3)}  star ${String(x.born || '-').padStart(3)}  ${x.card.status}: ${(x.card.why || '').slice(0, 110)}`);
        if (process.argv.includes('--card')) console.log(JSON.stringify({ ...x.card, sources: undefined }, null, 1));
      }
      if (!only.length && ((count.first || 0) < FLOOR[set] || count.FAILED)) { process.exitCode = 1; console.log(`${set} is worse than before: ${FLOOR[set]} came first`); }
      console.log(`${set}: ${list.length} programs. First: ${count.first || 0}, on the card: ${count['on card'] || 0}, further back: ${count.further || 0}, missed: ${count.missed || 0}${count.FAILED ? `, FAILED: ${count.FAILED}` : ''}`);
    }
  });
}
