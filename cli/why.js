'use strict';
// cj why: "this is wrong, why?" in the terminal. One question after the other, until we stand at the wrong line.
const readline = require('readline');
const { BuildError } = require('../engine/build');
const { savedRuns, openRun } = require('../engine/session');
const { viewOf } = require('../engine/view');
const { c, clean, cut } = require('./print');

/** @param {string[]} words  a wrong text from the output, or file:line of a line that did not run, or nothing */
async function why(words, root) {
  const json = words.includes('--json'), given = words.find(w => w.startsWith('--answers=')), end = words.includes('--end'), rest = words.filter(w => !w.startsWith('--'));
  const runs = root ? savedRuns(root) : [];
  if (!runs.length) throw new BuildError('There is no saved run here. First: cj run main.py');
  const view = viewOf(openRun(runs[0])), info = view.ask('start');
  if (!info.why) throw new BuildError(info.steps ? 'cj why works for Python, JavaScript and Java. For C and C++ it is not ready yet: use cj open, or cj compare' : 'The last run has no steps, so there is nothing to ask about');
  const text = rest.join(' '), place = /^(.+):(\d+)$/.exec(text), file = place && info.files.map(f => f.name).find(f => f === place[1] || f.endsWith('/' + place[1])), from = end ? { end } : place && file ? { name: file, line: +place[2] } : text ? { text } : {};
  const answers = given ? given.slice(10).split(/[ ,]+/).filter(Boolean) : [], ask = () => { try { return view.ask('why', { ...from, answers }); } catch (e) { if (/unknown answer/.test(e.message)) throw new BuildError('This answer does not fit to the question. The answers are in the list, for example u0'); throw e; } };
  let q = ask();
  if (json) { console.log(JSON.stringify(q, null, 2)); return 0; }
  console.log(c.dim(`\n  ${[info.name, ...info.args].join(' ')}`));
  const lines = process.stdin.isTTY || !process.stdin.closed ? reader() : null;
  let more = false;
  for (;;) {
    const list = print(q, more);
    if (q.done || q.lost) return q.done ? 0 : 1;
    if (!list.length) { if (lines) lines.close(); return 0; }
    const a = lines ? await lines.next(`  Number${answers.length ? ', b = back' : ''}, q = stop: `) : null;
    if (a === null || /^(q|quit|exit)$/i.test(a)) { if (lines) lines.close(); return 0; }
    if (/^b/i.test(a)) { answers.pop(); more = false; } else if (/^m/i.test(a)) more = true; else if (list[+a - 1]) { answers.push(list[+a - 1].answer); more = false; } else { console.log(c.yellow(`  Type a number from 1 to ${list.length}.`)); continue; }
    q = ask();
    if (q.done || q.lost) { print(q, false); lines.close(); return q.done ? 0 : 1; }
  }
}
/** Reads line by line, from a person or from a file */
function reader() {
  const r = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY }), ready = [], waits = [];
  let over = false;
  r.on('line', l => { const w = waits.shift(); if (w) w(l.trim()); else ready.push(l.trim()); });
  r.on('close', () => { over = true; for (const w of waits.splice(0)) w(null); });
  return { next: q => { process.stdout.write(q); return ready.length ? Promise.resolve(ready.shift()) : over ? Promise.resolve(null) : new Promise(ok => waits.push(ok)); }, close: () => r.close() };
}
/** Long sentences go on in the next line */
const wrap = (t, n) => { const out = ['']; for (const w of t.split(' ')) if ((out[out.length - 1] + w).length < n) out[out.length - 1] += `${w} `; else out.push(cut(w, n) + ' '); return out.map(l => l.trimEnd()).slice(0, 8); };
/** Prints a question. Gives back the buttons in the order of their numbers */
function print(q, more) {
  const out = [''], width = Math.max(60, Math.min(process.stdout.columns || 100, 130)), list = [];
  if (q.missing && !q.done) out.push(c.dim(`  line ${q.missing.line}: ${cut(clean(q.missing.text), width - 14)}`));
  out.push(`  ${q.done ? c.yellow('★ ') + c.bold(clean(q.title)) : q.lost ? c.yellow(q.title) : c.bold(clean(q.title))}`);
  if (q.place) out.push(`  ${c.blue(`${q.place.file}:${q.place.line}`)}   ${cut(clean(q.place.text), width - 30)}`);
  for (const n of q.notes) for (const l of wrap(clean(n), width - 4)) out.push(c.dim('  ' + l));
  let hidden = 0;
  for (const g of q.groups) {
    if (g.more && !more) { hidden += g.list.length; continue; }
    if (g.title) out.push('', '  ' + g.title); else out.push('');
    for (const x of g.list) { list.push(x); const n = String(list.length).padStart(4); out.push(`${n}  ${cut(clean(x.text), width - 40)}${x.value ? c.blue('  ' + cut(clean(x.value), 60)) : ''}${x.note ? c.dim('  ' + cut(clean(x.note), Math.max(30, width - 50))) : ''}`); }
  }
  if (hidden) out.push('', c.dim(`     m = ${hidden} more`));
  console.log(out.join('\n') + '\n');
  return list;
}
module.exports = { why };
