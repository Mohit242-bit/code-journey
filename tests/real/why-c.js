'use strict';
// "This is wrong. Why?" in the real C programs of programs.js. Like why.js: the person who answers is played by the healthy program.
// The person sees what the screen shows: names, values, parts, checks. It does not know which line was changed.
//   node tests/real/why-c.js [names, or set1 …] [--talk]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cases, prepare, setUp, compile } = require('./programs');
const { search } = require('../bugs-why');
const { ask } = require('./why');
const { inParallel } = require('../bugs');
const { run } = require('../../engine/run');
const { Journey } = require('../../engine/journey');
const { makeCard } = require('../../engine/card');
const { View } = require('../../engine/view');
const { Why } = require('../../engine/why');
const { Picture } = require('../../engine/picture');
const { walk } = require('../../engine/compare');
const { KIND } = require('../../engine/recording');
const source = require('../../engine/source');

const plain = t => String(t).replace(/0x[0-9a-f]+/g, '0x');

/** Knows the healthy run A and the wrong run B, and answers the questions of B */
class Person {
  constructor(a, b) {
    this.a = a; this.b = b; this.twin = new Map();
    const w = walk(a, b, { most: 1e9, pair: (n, m) => this.twin.set(m, n) });
    this.lineBefore = (file, line) => w.match(file).to.indexOf(line);        // where was this line in the old text?
    this.steps = new Map();
    this.A = new View(a); this.B = new View(b); this.whyA = new Why(this.A);
    source.remember(b.sources);
  }
  /** Reads something in the healthy run. source.js holds the texts of one version at a time */
  inA(work) { source.remember(this.a.sources); try { return work(); } finally { source.remember(this.b.sources); } }
  get whyB() { return this.B.why_; }

  /** The same step in the healthy run: the same line, in the same round, in the same call. Another round of the loop is not the same step */
  sameStep(n) {
    const { A, B, whyA } = this, rounds = (v, x) => new Map(v.story.loopsAt(x).map(l => [v === A ? v.lineOfLoop(l) : this.lineBefore(B.j.steps[x].file, v.lineOfLoop(l)), v.story.roundOf(l, x)]).filter(([l]) => l !== (v === A ? v.j.steps[x].line : this.lineBefore(B.j.steps[x].file, v.j.steps[x].line))).slice(0, 2)),
      alike = (x, y) => [...x.keys(), ...y.keys()].every(l => (x.get(l) || 0) === (y.get(l) || 0));      // a loop that stopped in its first round is not known as a loop
    if (n === undefined || n < 0) return undefined;
    if (this.steps.has(n)) return this.steps.get(n);
    const k = this.twin.get(n), mine = rounds(B, n), { line, file, call } = B.j.steps[n], first = this.twinCall(call);
    const found = this.inA(() => {
      if (k !== undefined && alike(rounds(A, k), mine)) return k;
      // the walk can pair another round. Then we look for the right one in the same call
      const home = k !== undefined ? A.j.steps[k].call : first === undefined ? -1 : first, old = home < 0 ? 0 : this.lineBefore(file, line), all = old ? whyA.stepsOn(file, old).filter(x => A.j.steps[x].call === home) : [];
      return all.slice(0, 20000).find(x => alike(rounds(A, x), mine));
    });
    this.steps.set(n, found);
    return found;
  }
  /** The same call in the healthy run: made by the same step, or its first step belongs to the first step of another call */
  twinCall(id) {
    const { A, B } = this, c = B.j.calls[id], k = this.twin.get(c.first);
    if (k !== undefined) return A.j.steps[k].call;
    const up = c.by >= 0 ? this.sameStep(c.by) : undefined;
    if (up === undefined) return undefined;
    const at = B.j.calls.filter(x => x.by === c.by && x.fn === c.fn).indexOf(c), z = A.j.calls.filter(x => x.by === up && x.fn === c.fn)[at];
    return z && z.id;
  }
  /** Everything that a step used, of all its statements */
  usesAt(w, n) {
    const h = w.at(n), out = [], seen = new Set(), until = Math.max(h.until, w.j.endOf(n));
    for (const p of [h.pos, ...w.j.eventsOf(n).filter(e => w.j.callOf[e] === h.call).map(e => w.pos(e))]) {
      const q = p < 0 ? null : w.piece({ ...h, pos: p });
      if (!q || seen.has(q.from)) continue;
      seen.add(q.from);
      let last = until;
      for (const e of w.j.eventsOf(n)) if (w.j.callOf[e] === h.call && w.pos(e) >= q.from && w.pos(e) < q.end) last = e;
      const later = w.j.eventsOf(n).some(e => e > last && w.j.callOf[e] === h.call && w.pos(e) >= 0 && w.j.rec.kind[e] !== KIND.BLOCK), end = later ? last : until;
      const all = w.withBoxes(w.usesIn(h.call, q.from, q.end, end), h, q, [q.from, q.end]);
      out.push(...all, ...all.filter(u => u.made !== undefined).flatMap(u => w.usesIn(h.call, q.from, q.end, end, null, u.made)));
    }
    return out;
  }
  /** Do both values look the same, also their parts? */
  same(u, v, deep = 2) {
    const x = this.inA(() => plain(this.whyA.value(u))), y = plain(this.whyB.value(v));
    if (x !== y) return false;
    if (!deep) return true;
    const p = this.inA(() => this.whyA.parts(this.whyA.nowOf(u))), q = this.whyB.parts(this.whyB.nowOf(v));
    return p.length === q.length && q.every((f, i) => p[i].name === f.name && this.same(p[i], f, deep - 1));
  }
  /** Is this value another one in the healthy run? null: it was not there */
  wrong(u, deep = 2) {
    const e = u.made !== undefined ? this.B.j.calls[u.made].at : u.event !== undefined ? u.event : u.e, n = this.sameStep(this.whyB.stepAt(u.call, e));
    if (n === undefined) return null;
    const z = this.inA(() => this.usesAt(this.whyA, n)).find(x => x.name === u.name);
    return z ? !this.same(z, u, deep) : null;
  }
  /** Did the healthy run call this function in the same step too, with the same values? */
  sameCall(q) {
    const k = this.sameStep(q.caller.step), c = this.B.j.calls[q.call], given = (v, x) => v.story.argsOf(x, null).map(a => plain(a.text)).join();
    if (k === undefined) return false;
    const mine = given(this.B, c);
    return this.inA(() => this.A.j.calls.some(x => x.by === k && x.fn === c.fn && given(this.A, x) === mine));
  }
  /** An arrow that points to another thing: then the parts of this thing are other ones too, and say nothing */
  moved(now) {
    const k = this.sameStep(this.whyB.stepAt(now.call, now.e)), y = plain(this.whyB.value(now.type ? now : { ...now, name: '' }));
    if (k === undefined || !y.startsWith('→')) return false;
    return this.inA(() => { const z = this.usesAt(this.whyA, k).find(x => x.name === now.name); return !!z && plain(this.whyA.value(z)) !== y; });
  }
  /** This check said something else in the healthy run (null: it was not there) */
  otherCheck(c) {
    const { A, whyA } = this, n = this.sameStep(c.step), was = this.B.story.findCheck(c.step, c.s);
    if (n === undefined || !was) return null;
    const label = c.s.kind === 'switch' ? this.B.story.labelOf({ s: c.s, to: was.to }) : '';
    return this.inA(() => {
      const body = whyA.body(A.j.steps[n].call), pos = A.story.positionOf(n), s = body && body.all.find(x => x.kind === c.s.kind && pos >= x.head[0] && pos < x.head[1]), x = s && A.story.findCheck(n, s);
      if (!x) return null;
      if (c.s.kind === 'switch') { const to = A.story.labelOf({ s, to: x.to }); return !!to && !!label && to !== label; }
      return x.ok !== was.ok;
    });
  }
  /** What a line wrote: is it another value in the healthy run? null: we cannot say */
  wroteOther(step) {
    const writes = v => new Map([...v.j.calls.filter(c => c.by === v.n_ && c.own).flatMap((c, i) => v.story.argsOf(c, null).map(a => [`${i} ${c.fn} ${a.name}`, plain(a.text)])), ...v.j.eventsOf(v.n_).filter(e => v.j.rec.kind[e] === KIND.STORE && v.j.nameOf(e)).map(e => [v.j.nameOf(e), plain((v.story.value(e, Picture.atEvent(v.j, e, v.j.callOf[e])) || {}).text)])]), n = this.sameStep(step);
    if (n === undefined) return null;
    this.B.n_ = step; this.A.n_ = n;
    const mine = writes(this.B), theirs = this.inA(() => writes(this.A));
    let any = null;
    for (const [name, x] of mine) if (theirs.has(name)) any = any || theirs.get(name) !== x;
    return any;
  }
  /** Where did the healthy run write in this step? */
  placeOf(o, k) { const { j } = this.A, e = j.eventsOf(k).filter(x => j.rec.kind[x] === KIND.STORE).pop(); return e === undefined ? -1 : j.rec.addr[e]; }
  missing() { const g = this.B.why_.state.gap, text = g ? (g.to < this.B.j.rec.n ? this.B.j.rec.text(g.to).trim() : '') : ''; return !!text && this.wanted.indexOf(text, 1) > 0; }

  answer(q) {
    const { go } = q, first = l => l.findIndex(u => this.wrong(u)), n = q.step >= 0 ? this.sameStep(q.step) : undefined;
    if (q.gap) { const c = go.checks.findIndex(x => this.otherCheck(x)); return c >= 0 ? 'c' + c : 'none'; }
    if (q.here) {
      const s = go.skipped.findLastIndex(c => this.otherCheck(c)), c = go.checks.findIndex(x => this.otherCheck(x));
      if (q.calls && n !== undefined) { const u = first(go.used); return u >= 0 ? 'u' + u : 'line'; }
      return s >= 0 ? 's' + s : c >= 0 ? 'c' + c : go.checks.length && this.sameStep(go.checks[0].step) === undefined ? 'c0' : q.caller && !this.sameCall(q) ? 'call' : 'line';
    }
    const given = (q.freed || []).find(f => this.sameStep(f.step) === undefined);      // the message says that the memory was given back: look there first
    if (given) return 'w' + given.step;
    if (q.stopped) {                                           // the message names the bad value: an empty pointer, or index 64
      const bad = (/index (-?\d+) is outside/.exec(q.stopped) || [])[1] || (/empty pointer/.test(q.stopped) ? 'NULL' : ''), k = q.used.findIndex(u => bad && u.value === bad);
      if (k >= 0) return 'u' + k;
    }
    const arrow = go.used.findIndex(u => u.leads && this.wrong(u, 0));      // the arrow already points to the wrong thing: then this is the first wrong value
    if (arrow >= 0) return 'u' + arrow;
    const room = (q.room || []).find(r => { const k = this.sameStep(r.step), a = k === undefined ? null : this.inA(() => this.A.story.allocIn(k)), b = this.B.story.allocIn(r.step); return a && b && a.size !== b.size; });
    if (room) return 'r' + (q.room.length - 1);                // the last one is the line that asked for this size
    const skipped = go.skipped.findIndex(c => this.otherCheck(c));
    if (n === undefined && q.step >= 0) return skipped >= 0 ? 's' + skipped : 'way';
    const u = first(go.used);
    if (u >= 0) return 'u' + u;
    if (skipped >= 0) return 's' + skipped;
    const l = (go.leads || []).findIndex(x => this.wrong(x, 0));     // the wrong one? Not: is something in it wrong
    if (l >= 0) return 'l' + l;
    const origin = go.now && go.now.name ? { ...go.now, call: go.now.call } : null, moved = origin && this.moved(origin);
    if (go.things.length && go.now && !moved) {
      const m = this.whyB.stepAt(go.now.call, go.now.e), k = this.sameStep(m), theirs = k === undefined ? [] : this.inA(() => { const z = this.usesAt(this.whyA, k).find(x => x.name === go.now.name); return z ? this.whyA.parts(this.whyA.nowOf(z)) : []; }), e = go.things.findIndex((t, i) => theirs[i] && theirs[i].name === t.name && !this.same(theirs[i], t, 1));
      if (e >= 0) return 'e' + e;
    }
    const other_ = (q.others || []).find(o => { const k = this.sameStep(o.step); return k !== undefined && !this.inA(() => this.whyA.beside_(this.placeOf(o, k), this.A.j.endOf(k) + 1)).some(z => z.value === o.value); });
    if (other_) return 'w' + other_.step;
    if (q.miss && this.missing()) return 'miss';
    // everything on this line is right. If its own result is right too, a line on the way took the wrong thing, or should not run at all
    const way = [...(go.stops || new Map()).keys()].filter(w => w !== q.step), extra = way.findLast(w => this.sameStep(w) === undefined), other = q.step >= 0 && this.wroteOther(q.step) === false ? way.findLast(w => this.wroteOther(w)) : undefined;
    return extra !== undefined ? 'w' + extra : other !== undefined ? 'w' + other : 'line';
  }
}

async function one(c, base, talk) {
  if (!c.edits.length) return null;
  try {
    const s = await setUp(c, base), side = async (name, folder) => {
      const program = path.join(s.work, 'p-' + name);
      await compile(folder, program, base.include);
      const r = await run({ program, args: c.args, folder: path.join(s.work, 'run-' + name), cwd: s.work, input: '', seconds: 5, first: true, events: 1 << 21 });
      source.forget();
      const journey = new Journey(program, r.recording), sources = {};
      for (const f of journey.files) sources[f] = fs.readFileSync(f, 'utf8');
      return { journey, sources, stdout: r.stdout, stderr: r.stderr || '', build: '', folder: s.work, card: makeCard(journey, r), about: { root: folder, args: c.args, program } };
    };
    const a = await side('old', s.old), b = await side('new', s.code), f = p => p && p.replace(s.old + '/', s.code + '/');
    a.sources = Object.fromEntries(Object.entries(a.sources).map(([k, v]) => [f(k), v])); a.about.root = f(a.about.root);
    a.journey.files = new Set([...a.journey.files].map(f));
    for (const list of [a.journey.places, a.journey.steps, a.journey.calls]) for (const x of list) if (x) x.file = f(x.file);
    source.forget(); source.remember(b.sources);
    const x = ask({ a, b, homes: [], right: { file: s.file, line: s.right }, talk, Who: Person });
    if (talk !== 'reach') return { ...c, ...x };
    const problems = [], way = x.person ? search(x.person.B, x.from, s.right, problems, 3000, s.file) : null;      // is there any way of answers to the right line? The person is not asked here
    return { ...c, ...x, words: [], way, problems, text: `${way ? `${way.way.length} answers: ${way.way.join(' ')}` : 'NOT REACHED'}${problems.length ? '   ! ' + problems[0].slice(0, 160) : ''}` };
  } catch (e) { return { ...c, result: 'FAILED', clicks: 0, words: [], text: 'FAILED ' + e.stack.split('\n').slice(0, 4).join(' ') }; }
}
async function real(names = [], talk = false) {
  const base = await prepare();
  if (!base) return null;
  try { return (await inParallel(cases.filter(c => c.right && (!names.length || names.includes(c.name) || names.includes('set' + c.set))), Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2), c => one(c, base, talk))).filter(Boolean); } finally { fs.rmSync(base.folder, { recursive: true, force: true }); }
}
module.exports = { real, Person };
if (require.main === module) real(process.argv.slice(2).filter(x => !x.startsWith('--')), process.argv.includes('--reach') ? 'reach' : process.argv.includes('--talk')).then(all => {
  if (!all) { console.log('No fitting kernel sources on this computer.'); return; }
  if (process.argv.includes('--reach')) { for (const x of all) console.log(`${x.name.padEnd(20)} ${x.text}`); console.log(`${all.filter(x => x.way).length} of ${all.length}: a way of answers leads to the right line`); return; }
  for (const x of all) console.log(`${x.words.join('\n')}${x.words.length ? '\n' : ''}${x.name.padEnd(20)} ${x.text}`);
  const n = w => all.filter(x => x.result === w).length;
  console.log(`${all.length} bugs: ${n('line')} right line, ${n('beside')} beside it, ${n('other')} other line, ${n('LOST')} lost, ${n('NO END')} no end, ${n('NOTHING TO SEE')} nothing to see, ${n('FAILED')} failed.  One of the questions stood at the right line: ${all.filter(x => x.stood).length}`);
});
