'use strict';
// cj compare: two runs side by side, and the first place where they are different.
const fs = require('fs');
const path = require('path');
const { compare } = require('../engine/compare');
const { splitWords } = require('../engine/command');
const { BuildError } = require('../engine/build');
const { savedRuns } = require('../engine/session');
const { c, clean, cut, where } = require('./print');

const said = parts => clean(parts.map(p => (Array.isArray(p) ? p[1] : p)).join(''));
const ENDS = { ok: 'finished without an error', crash: 'crash', stopped_itself: 'stopped itself', test_failed: 'a test failed', never_ends: 'did not end', waits_for_input: 'waits for input', still_waits: 'still waits', too_much_memory: 'took too much memory', too_big: 'a number was out of range', wrong_output: 'finished', not_there: 'a value that does not exist' };

function printCompare(r, { cwd, root }) {
  const wide = Math.min(26, Math.max(...r.labels.map(l => l.length))), label = k => (k ? c.red : c.green)(cut(r.labels[k], wide).padEnd(wide)), out = [''], place = p => where(cwd, { file: path.resolve(root, p.file), line: p.line });
  r.labels.forEach((_, k) => { const x = r.cards[k]; out.push(`  ${label(k)}  ${ENDS[x.status] || x.status}${x.why && x.status !== 'ok' ? ': ' + clean(x.why) : ''}`); });
  const show = (d, big) => {
    const s = d.at, notes = d.changed ? 'this line was changed' : d.added ? 'this line is new' : d.removed ? 'this line was taken away' : '';
    out.push(`  ${big ? c.yellow('★') : ' '} ${c.blue(place(s))}${s.old ? c.dim(' (old code)') : ''}  ${cut(clean(s.text), 70)}${notes ? c.yellow('   ← ' + notes) : ''}`);
    [d.a, d.b].forEach((x, k) => {
      if (!x) return;
      const next = x.stops ? c.bold('the program stops here') : x.next ? `then line ${x.next.line}: ${cut(clean(x.next.text), 50)}` : x.left ? 'then an error leaves this function' : 'then this function ends';
      const what = d.kind === 'value' ? (d.given ? `calls ${clean(d.given)} with ` : '') + (d.moved ? `writes to ${x.place} of ${clean(x.name.replace(/\[[^[\]]*\]$/, ''))}` : x.value === null ? `${clean(x.name || 'the data')} has other content` : `${clean(x.name || 'value')} ${x.says ? '' : /^(→|NULL)/.test(x.value) ? 'is ' : '= '}${clean(x.value)}`) : next;
      out.push(`      ${label(k)}  ${what}`);
      if (big && d.kind !== 'value') out.push(`      ${' '.repeat(wide)}  ${c.dim(cut(said(x.say), 110))}`);
    });
  };
  if (!r.list.length) {
    out.push('', r.output.same ? `  ${c.green(c.bold('NO DIFFERENCE'))}   Both runs do the same${r.short ? ' as far as they were recorded' : ''}.` : c.yellow('  The output is different, but I found no other way and no other value in the recorded part.'));
  } else {
    out.push('', `  ${c.bold('The first difference')}${c.dim(r.mode === 'inputs' ? '   (where the program goes another way)' : '')}`, '');
    show(r.list[r.first], true);
    const rest = r.list.filter((_, i) => i !== r.first);
    if (rest.length) { out.push('', `  ${c.bold(r.first ? 'Other differences' : 'After that')}`); rest.slice(0, 5).forEach(d => show(d, false)); if (rest.length > 5) out.push(c.dim(`    and ${rest.length - 5} more`)); }
  }
  if (!r.output.same) { out.push('', `  ${c.bold('The output')} is different in line ${r.output.line}`); [r.output.a, r.output.b].forEach((t, k) => out.push(`      ${label(k)}  ${t === null ? c.dim('nothing') : cut(clean(t), 90)}`)); }
  if (r.noise) out.push('', c.dim(`  Note  ${r.noise} ${r.noise === 1 ? 'place is' : 'places are'} different in every run (time, random numbers). I did not count them.`));
  if (r.touched) out.push(c.dim('  Note  the program changes files. So the second run may see other files than the first.'));
  if (r.short) out.push(c.dim('  Note  a long run: only the beginning was compared.'));
  out.push('', c.dim('  cj open   shows both runs in the browser'), '');
  console.log(out.join('\n').replace(/[ \t]+$/gm, ''));
}

/** @param {any} o  the options of the command  @param {any} allow  @param {string|null} root  the project with saved runs */
async function run(o, allow, root) {
  const cwd = process.cwd(), file = n => (o[n] === undefined ? undefined : fs.readFileSync(o[n])), inputs = ['good', 'bad', 'good-input', 'bad-input'].filter(k => o[k] !== undefined);
  const about = { targets: o.targets, args: o.args, cwd, input: file('input'), seconds: o.seconds ? Number(o.seconds) : undefined, allow: o.yes ? async () => true : allow };
  if (inputs.length) {
    if (!(inputs.some(k => k.startsWith('good')) && inputs.some(k => k.startsWith('bad')))) throw new BuildError('I need both sides, for example: cj compare --good bread --bad butter ./bill');
    Object.assign(about, { mode: 'inputs', good: splitWords(o.good || ''), bad: splitWords(o.bad || ''), goodInput: file('good-input'), badInput: file('bad-input') });
  } else if (o.run !== undefined) {
    const runs = root ? savedRuns(root) : [], n = Number(o.run);
    if (!(n >= 1 && n <= runs.length)) throw new BuildError(runs.length ? `--run needs a number from 1 (the last run) to ${runs.length}` : 'There are no saved runs here.');
    Object.assign(about, { mode: 'run', run: runs[n - 1], targets: ['-'] });
  } else Object.assign(about, { mode: 'before', before: o.before || 'HEAD' });
  if (!about.targets.length && !fs.existsSync('journey.json')) throw new BuildError('Which program? For example: cj compare ./bill butter');
  const say = o.json ? () => {} : x => { if (process.stderr.isTTY) process.stderr.write(`\r\x1b[K${x ? c.dim('  ' + x + ' …') : ''}`); };
  const names = { good: 'the input that works', bad: 'the other input', before: 'the older version', now: 'the program', again: 'a second look' };
  const r = await compare({ ...about, onState: (s, what) => say(s === 'compare' ? 'comparing' : `${{ build: 'building', run: 'running', read: 'reading' }[s] || s} ${names[what] || ''}`) });
  say('');
  if (o.json) console.log(JSON.stringify(r.result, null, 2)); else printCompare(r.result, { cwd, root: r.b.about.root });
  return r.result.list.length || !r.result.output.same ? 1 : 0;
}
module.exports = { compare: run };
