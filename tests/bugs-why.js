'use strict';
// "This is wrong. Why?" for the small C and C++ programs with one planted bug: is there a way of answers from the wrong output (or from the stop) to the line with the mark CAUSE?
// This program tries all answers. So it only shows that the way exists, and how many answers it needs. It does not show that a person finds it.
//   node tests/bugs-why.js               every set
//   node tests/bugs-why.js set2 b_x      only this set, only this program
//   node tests/bugs-why.js --all         one line for every program, with the way
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build, inParallel } = require('./bugs');
const { run } = require('../engine/run');
const { Journey } = require('../engine/journey');
const { makeCard } = require('../engine/card');
const { View } = require('../engine/view');
const source = require('../engine/source');

const SETS = ['set1', 'set2', 'set3', 'set4', 'cpp1'], C = /\.c(pp)?$/, MOST = 2500;

/** All answers, the short ways first. Returns { way, title } or null. Every question is also checked: no empty words, no answer that breaks */
function search(view, from, right, problems, most = MOST, file = '') {
  const seen = new Set(), queue = [[]];
  let asked = 0;
  while (queue.length && asked < most) {
    const answers = queue.shift();
    let q;
    try { q = view.ask('why', { ...from, answers }); } catch (e) { problems.push(`${answers.join(' ')}: ${e.stack.split('\n').slice(0, 2).join(' ')}`); continue; }
    asked++;
    for (const t of [q.title, ...q.notes, ...q.groups.flatMap(g => [g.title, ...g.list.flatMap(b => [b.text, b.value, b.note])])]) if (/undefined|NaN|\[object|\(\)\(\)/.test(t || '')) problems.push(`${answers.join(' ')}: ${t}`);
    const at = q.place ? `${q.title} ${q.place.file}:${q.place.line} ${q.place.step} ${q.groups.flatMap(g => g.list.map(b => b.answer + b.text)).join()}` : q.title;
    if (seen.has(at)) continue;
    seen.add(at);
    if (q.place && (!file || file.endsWith(q.place.file)) && right >= q.place.line && right <= (q.place.to || q.place.line) && q.groups.some(g => g.list.some(b => b.answer === 'line'))) return { way: answers, title: q.title, asked };
    if (answers.length < 10) for (const g of q.groups) for (const b of g.list) if (b.answer !== 'line' && b.answer !== 'none') queue.push([...answers, b.answer]);
  }
  return null;
}

async function one(file, work) {
  const name = path.basename(file).replace(C, ''), folder = path.join(work, name), text = fs.readFileSync(file, 'utf8'), first = text.split('\n')[0], problems = [];
  const right = text.split('\n').findIndex(l => l.includes('/*CAUSE*/')) + 1, input = (/IN (\S+)/.exec(first) || [])[1], expected = (/OUT (\S+)/.exec(first) || [])[1];
  fs.mkdirSync(folder, { recursive: true });
  try {
    const program = path.join(folder, 'p');
    await build(file, program);
    const r = await run({ program, folder: path.join(folder, 'run'), cwd: folder, input: (input || '') + '\n', seconds: C.exec(file)[1] ? 5 : 2, events: 1 << 18 }), journey = new Journey(program, r.recording), card = makeCard(journey, { ...r, expected });
    const view = new View({ about: { root: path.dirname(file), program }, card, journey, sources: {}, folder, stderr: '', build: '', stdout: '' }), start = view.ask('why', {});
    let found = null, from = {};
    if (start.place || start.groups.length) found = search(view, from, right, problems);
    if (!found) { from = { end: true }; found = search(view, from, right, problems, 400); }
    return { name, right, status: card.status, found, end: !!from.end, problems };
  } catch (e) { return { name, right, status: 'FAILED', found: null, problems: [e.stack.split('\n').slice(0, 3).join(' ')] }; }
}

async function reach({ sets = SETS, only = [], jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2) } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-why-')), out = {};
  try {
    fs.writeFileSync(path.join(work, 'first.cpp'), 'int main() { return 0; }\n');
    await build(path.join(work, 'first.cpp'), path.join(work, 'first'));                  // builds the recorder once, before the parallel part
    for (const set of sets) {
      const files = fs.readdirSync(path.join(__dirname, 'bugs', set)).filter(f => C.test(f) && (!only.length || only.includes(f.replace(C, ''))));
      out[set] = await inParallel(files, jobs, f => one(path.join(__dirname, 'bugs', set, f), path.join(work, set)));
      source.remember({});
    }
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
  return out;
}
module.exports = { reach, search };

if (require.main === module) {
  const words = process.argv.slice(2).filter(a => !a.startsWith('--')), isSet = w => /^(set|cpp)\d$/.test(w), sets = words.filter(isSet), only = words.filter(w => !isSet(w)), all = process.argv.includes('--all');
  reach({ sets: sets.length ? sets : undefined, only }).then(result => {
    let good = 0, count = 0;
    for (const [set, list] of Object.entries(result)) for (const x of list) {
      count++; if (x.found) good++;
      if (all || !x.found || x.problems.length) console.log(`${set} ${x.name.padEnd(18)} ${x.status.padEnd(13)} line ${String(x.right).padEnd(3)} ${x.found ? `${x.found.way.length} answers${x.end ? ' (from the end)' : ''}: ${x.found.way.join(' ')}   ${x.found.title}` : 'NOT REACHED'}`.slice(0, 200));
      for (const p of x.problems.slice(0, 3)) console.log('      ! ' + p.slice(0, 220));
    }
    console.log(`${good} of ${count}: a way of answers leads to the wrong line`);
    if (process.env.CJ_TIMES) console.log(result);
  });
}
