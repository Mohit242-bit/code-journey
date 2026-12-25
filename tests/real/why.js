'use strict';
// "This is wrong. Why?" in real Python, JavaScript and Java programs with one planted bug (tape-cases.js).
// The person who answers is played by the healthy program: it knows which value is wrong, because we walk through both runs together.
// So this measures: if every answer is right, do the questions end at the wrong line, and after how many clicks?
//   node tests/real/why.js [names, a, b] [--talk]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PROGRAMS, cases } = require('./tape-cases');
const { lay, plant, home } = require('./tape');
const { inParallel } = require('../bugs');
const { follow } = require('../../engine/session');
const { TapeView } = require('../../engine/tape/view');
const { Why } = require('../../engine/tape/why');
const { walk } = require('../../engine/tape/compare');
const { OP } = require('../../engine/tape/read');
const { LANGUAGES } = require('../../engine/tape/languages');

const B_ = person => person.B.p;
const MOST = 40;                                               // so many answers at most

/** Knows the healthy run A and the wrong run B, and answers the questions of B */
class Person {
  constructor(a, b, homes) {
    this.A = new TapeView(a); this.B = new TapeView(b); this.homes = homes; this.twin = new Map();
    this.walk = walk(a, b, { most: 1e9, pair: (n, m) => this.twin.set(m, n) });
    this.whyA = new Why(this.A);
  }
  /** Is this the same value in both runs? */
  same(x, ex, y, ey, deep = 0) {
    const { A, B } = this, a = A.d.objectOf(x), b = B.d.objectOf(y), clean = s => this.homes.reduce((t, h) => t.split(h).join('~'), s).replace(/0x[0-9a-f]+|@[0-9a-f]{5,8}\b/g, '0x');
    if (a && b && (a.type !== b.type || a.kind !== b.kind)) return false;
    if (!a || !b || a.kind === 'other' || b.kind === 'other' || deep > 5) return !a === !b && (deep > 5 || clean(A.d.text(x, ex, '', 4000)) === clean(B.d.text(y, ey, '', 4000)));
    if (this.walk.toA.get(b.id) === a.id && deep > 2) return true;
    const fa = A.d.fields(a, ex, 400), fb = B.d.fields(b, ey, 400), key = (v, f) => v.p.tape.words[f.key], theirs = new Map(fa.map(f => [key(A, f), f]));
    if (a.kind === 'set') return clean(A.d.text(x, ex, '', 4000)).length === clean(B.d.text(y, ey, '', 4000)).length;
    return fa.length === fb.length && fb.every(f => { const z = theirs.get(key(B, f)); return z && this.same(A.p.raw(z.val), ex, B.p.raw(f.val), ey, deep + 1); });
  }
  /** This check said something else in the healthy run (null: it was not there) */
  otherCheck(c) {
    if (c.comp) return this.otherTest(c);
    if (c.rounds) { const l = B_(this).loops.find(x => x.rounds.length === c.rounds && B_(this).endOf(x.last) === c.event), k = l && this.twin.get(l.rounds[0]), z = k === undefined ? null : this.A.p.loops.find(x => x.rounds[0] === k); return z ? z.rounds.length !== c.rounds : null; }
    const { A, B } = this, k = c.loop ? this.twin.get(c.step) : (this.sameStep(c.step) ?? (c.site.kind === 'while' ? this.twin.get(c.step) : undefined));
    if (k === undefined) return null;
    if (c.loop) return A.p.steps[k].how !== 'end' && A.p.loops.some(l => l.rounds[0] === k);
    // the answer of this check. If it called something, the answer comes in a later piece of the same line
    const { site, call } = A.p.steps[k], from = A.p.steps[k].event;
    for (let e = A.p.firstAt(site, from - 1, A.p.n, [OP.t]); e >= 0; e = A.p.firstAt(site, e, A.p.n, [OP.t])) if (A.p.callAt(e) === call) return A.p.tape.valueAt(e) !== B.p.tape.valueAt(c.event);
    return null;
  }
  /** [x for x in list if test]: the same test in the healthy run, the same time that it was asked */
  otherTest(c) {
    const { A, B } = this, n = this.twin.get(c.step), s = c.site, z = A.p.sites.list.find(q => q && q.kind === s.kind && q.line === s.line && q.col === s.col && path.basename(A.p.sites.pathOf(q)) === path.basename(B.p.sites.pathOf(s)));
    if (n === undefined || !z) return null;
    const all = (v, site, call, end) => { const out = []; for (let e = v.p.lastAt(site, end, call, [OP.v]); e >= 0; e = v.p.lastAt(site, e, call, [OP.v])) out.unshift(e); return out; };
    const mine = all(B, c.test, B.p.steps[c.step].call, B.p.n), theirs = all(A, z.id, A.p.steps[n].call, A.p.n), e = theirs[mine.indexOf(c.event)];
    return e === undefined ? null : !this.same(A.p.raw(A.p.tape.val[e]), e, B.p.raw(B.p.tape.val[c.event]), c.event);
  }
  /** The person knows the right output. The text of this question comes there too, but later: something is missing before it */
  missing() { const { piece } = this.B.why_.state, text = piece ? piece.whole.trim() : ''; return !!text && this.wanted.indexOf(text, 1) > 0; }
  /** The same step in the healthy run. Another round of the loop is not the same step */
  sameStep(n) {
    const { A, B } = this, rounds = (v, x) => v.story.loopsAt(x).filter(l => l.line !== v.p.steps[x].line).slice(0, 2).map(l => v.story.roundOf(l, x)).join(), k = this.twin.get(n);
    if (k !== undefined) return rounds(A, k) === rounds(B, n) ? k : undefined;
    // the walk only pairs steps again after three equal ones. The same line in the same round, between the last pair and the next one, is the same step too
    let q = B.p.prev[n], i = 0;
    for (; q >= 0 && !this.twin.has(q) && i < 5000; i++) q = B.p.prev[q];
    if (q < 0 || !this.twin.has(q)) return undefined;
    const { line, how } = B.p.steps[n], file = path.basename(B.p.steps[n].file), mine = rounds(B, n), used = this.taken = this.taken || new Set(this.twin.values());
    for (let x = A.p.next[this.twin.get(q)], j = 0; x >= 0 && j < 5000 && !used.has(x); x = A.p.next[x], j++) if (A.p.steps[x].line === line && A.p.steps[x].how === how && path.basename(A.p.steps[x].file) === file && rounds(A, x) === mine) return x;
    return undefined;
  }
  /** The healthy run did not come to this check in this round. Then we take the next time that it did, after the last step that both runs have */
  nearCheck(n) {
    const { A, B } = this, same = this.sameStep(n);
    if (same !== undefined) return same;
    for (let q = B.p.prev[n], k = 0; q >= 0 && k < 5000; q = B.p.prev[q], k++) { const a = this.twin.get(q); if (a !== undefined) { const site = B.p.steps[n].site, line = B.p.steps[n].line, file = path.basename(B.p.steps[n].file); void site; for (let x = a, i = 0; x >= 0 && i < 5000; x = A.p.next[x], i++) if (x !== a && A.p.steps[x].line === line && path.basename(A.p.steps[x].file) === file) return x; return undefined; } }
    return undefined;
  }
  /** The number of the first used value that is another one in the healthy run, or -1 */
  wrongValue(q, n) {
    const { A, B, twin } = this, mine = B.why_.inStep(q.step), theirs = this.whyA.inStep(n);
    for (const [i, u] of q.go.used.entries()) {
      if (u.now) {                                             // thing 0 of a sorted list: a wrong thing, or a right thing at the wrong place?
        continue;
      } else if (u.kid !== undefined) {                               // what a small function gave back to a library
        const k = twin.get(B.p.calls[u.kid].first), y = k === undefined ? null : A.p.calls[A.p.steps[k].call];
        if (y && y.back && !this.same(A.p.raw(y.back.val), y.back.event, u.raw, u.event)) return i;
      } else {
        const l = theirs.filter(x => x.name === u.name), z = l[Math.max(0, mine.filter(x => x.name === u.name).findIndex(x => x.event === u.event))] || l[0] || (mine.length === theirs.length ? theirs[mine.findIndex(x => x.event === u.event)] : null);      // the names can hold values: f(12)
        if (z && !this.same(z.raw, z.event, u.raw, u.event)) return i;
      }
    }
    return -1;
  }
  answer(q) {
    if (q.gap) {                                               // which check, or which empty text, was another one in the healthy run?
      const u = q.go.used.findIndex(x => { const n = this.sameStep(this.B.p.stepOf[x.event]); return n !== undefined && this.wrongValue({ step: this.B.p.stepOf[x.event], go: { used: [x] } }, n) === 0; }), c = q.go.checks.findIndex(x => this.otherCheck(x));
      return u >= 0 ? 'u' + u : c >= 0 ? 'c' + c : 'none';
    }
    const { A, B, twin } = this, { go } = q, n = q.check ? (q.check.loop ? twin.get(q.step) : this.nearCheck(q.step)) : this.sameStep(q.step);
    if (q.here) {
      const s = go.skipped.findLastIndex(c => this.otherCheck(c)), c = go.checks.findIndex(x => this.otherCheck(x));
      if (q.calls && n !== undefined) { const u = this.wrongValue(q, n); return u >= 0 ? 'u' + u : 'line'; }      // the healthy run was here too, and called something else
      return s >= 0 ? 's' + s : c >= 0 ? 'c' + c : go.checks.length && this.sameStep(go.checks[0].step) === undefined ? 'c0' : q.caller ? 'call' : 'line';
    }
    const skipped = go.skipped.findIndex(c => this.otherCheck(c));
    if (n === undefined) return skipped >= 0 ? 's' + skipped : 'way';
    const u = this.wrongValue(q, n);
    if (u >= 0) return 'u' + u;
    if (skipped >= 0) return 's' + skipped;
    if (go.list) {
      const o = A.p.objects.get(this.walk.toA.get(go.list.id)), k = twin.get(B.p.stepOf[Math.min(go.event, B.p.n - 1)]), e = k === undefined ? A.p.n - 1 : A.p.endOf(k), all = o ? new Map(A.d.fields(o, e, 2000).map(f => [A.p.tape.words[f.key], f])) : null;
      for (const [i, f] of go.things.entries()) { const z = all && all.get(B.p.tape.words[f.key]); if (all && (!z || !this.same(A.p.raw(z.val), e, f.raw, f.event))) return 'e' + i; }
    }
    const test = go.checks.findIndex(c => c.comp && this.otherCheck(c));
    if (test >= 0) return 'c' + test;
    if (q.miss && this.missing()) return 'miss';
    // everything on this line is right. But perhaps a line on the way, that only passed the value on, should not run at all
    const extra = q.way.findLast(w => w.step !== undefined && w.step !== q.step && this.sameStep(w.step) === undefined);
    return extra ? 'w' + extra.step : 'line';
  }
}

async function why({ names = [], quiet = true, talk = false } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-real-why-')), healthy = {}, results = [];
  const wanted = cases.filter(c => home(PROGRAMS[c.program]) && LANGUAGES[PROGRAMS[c.program].language].find('/') && (!names.length || names.includes(c.name) || names.includes(c.set) || names.includes(c.program)));
  const run = async (program, cwd) => { const r = await follow({ targets: [PROGRAMS[program].main], args: [], cwd, seconds: 40, input: '', deep: false, steady: true }); return { ...r, sources: JSON.parse(fs.readFileSync(path.join(r.folder, 'sources.json'), 'utf8')), stdout: r.result.stdout }; };
  try {
    await inParallel(wanted, Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2), async c => {
      try {
        const one = path.join(base, c.program), two = path.join(base, 'bugs', c.name), right = plant(c, lay(c.program, two));
        if (!right) return results.push({ ...c, result: 'other version' });
        const a = await (healthy[c.program] = healthy[c.program] || run(c.program, lay(c.program, one))), b = await run(c.program, two), r = ask({ a, b, homes: [two, one], right, talk });
        results.push({ ...c, line: right.line, ...r });
        if (!quiet) console.log(`${r.words.join('\n')}${talk ? '\n' : ''}${c.set} ${c.name.padEnd(15)} ${r.text}${talk ? '\n' : ''}`);
      } catch (e) { results.push({ ...c, result: 'FAILED', error: e.stack }); if (!quiet) console.log(c.name, 'FAILED', e.stack.split('\n').slice(0, 4).join(' ')); }
    });
    return results;
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
/** One conversation: the first wrong letter of the output (or the stop), then question and answer until the end */
function ask({ a, b, homes, right, talk = false, Who = Person }) {
  const person = new Who(a, b, homes), { B } = person, answers = [], words = [];
  let at = 0, slow = 0;
  while (at < b.stdout.length && a.stdout[at] === b.stdout[at]) at++;
  if (a.stdout === b.stdout && !B.card.stopped) return { result: 'NOTHING TO SEE', clicks: 0, slow: 0, words, text: 'the output is the same: there is nothing to ask' };
  person.wanted = a.stdout.slice(at, at + 400);
  const more = at < b.stdout.length || (!B.card.stopped && at < a.stdout.length), step = !more && B.card.stopped ? B.card.stopped.step : -1, next = () => { const t = Date.now(), q = B.ask('why', { at: more ? at : -1, step, answers }) && { ...B.why_.state.q, asked: answers.length }; slow = Math.max(slow, Date.now() - t); return q; };
  if (talk) words.push(`wrong at ${more ? JSON.stringify(b.stdout.slice(Math.max(0, at - 30), at + 20)) : 'the stop'}`);
  let q = next();
  let stood = false;                                           // did one of the questions already stand at the right line?
  const stands = z => right.file.endsWith(z.file) && z.line <= right.line && (z.to || z.line) >= right.line;
  while (!q.found && !q.lost && answers.length < MOST) {
    stood = stood || stands(q);
    const x = person.answer(B.why_.state.q);
    if (talk) words.push(say(q, answers.length + 1, x));
    answers.push(x);
    q = next();
  }
  const file = q.found && right.file.endsWith(q.file), to = q.to || q.line, result = q.lost ? 'LOST' : !q.found ? 'NO END' : file && q.line <= right.line && to >= right.line ? 'line' : file && Math.abs(q.line - right.line) <= 3 ? 'beside' : 'other';
  return { result, stood: stood || result === 'line', clicks: answers.length, slow, q, words, person, from: { at: more ? at : -1, step }, text: `${result.padEnd(7)} after ${String(answers.length).padStart(2)} clicks (${answers.join(' ')}), right ${path.basename(right.file)}:${right.line}, found ${q.found ? path.basename(q.file) + ':' + q.line : '-'}  slowest ${slow} ms` };
}
/** One question in one line */
function say(q, n, x) {
  const list = (l, f) => (l.length > 8 ? `(${l.length}) ` : '') + l.slice(-8).map(f).join(' ; '), check = c => `${c.line} ${c.text}`;
  const head = q.here ? 'WHY HERE' : q.check ? `CHECK ${q.check.filled} ${q.check.yes}` : `gives ${(q.value || '').slice(0, 60)} ${q.why || q.lib || ''}`;
  return `  ${n}. [${(q.way || []).map(z => (z.more ? '…' : z.line)).join(' ')}] ${q.file}:${q.line} ${q.text.slice(0, 90)} | ${head} | used ${list(q.used, z => z.name + '=' + z.value.slice(0, 40))} | checks ${list(q.checks, check)} | skipped ${list(q.skipped, check)} | things ${list(q.things, z => z.name + '=' + z.value.slice(0, 20))} => ${x}`;
}
module.exports = { why, ask };

if (require.main === module) why({ names: process.argv.slice(2).filter(a => !a.startsWith('--')), quiet: false, talk: process.argv.includes('--talk') }).then(all => {
  const n = r => all.filter(x => x.result === r).length, right = all.filter(x => x.result === 'line').map(x => x.clicks).sort((a, b) => a - b);
  console.log(`${all.length - n('NOTHING TO SEE')} bugs: ${n('line')} right line, ${n('beside')} beside it, ${n('other')} other line, ${n('LOST')} lost, ${n('NO END')} no end, ${n('FAILED')} failed.  One of the questions stood at the right line: ${all.filter(x => x.stood).length}.  Clicks: ${right.length ? `${right[right.length >> 1]} in the middle, ${right[right.length - 1]} at most` : '-'}`);
});
