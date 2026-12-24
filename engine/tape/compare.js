'use strict';
// Two runs of a program in a language with objects, side by side. What is "the same value"?
// Texts and numbers are easy. An object has another number in every run, so we remember which object of the first run is which object of the second one.
const path = require('path');
const { OP } = require('./read');
const { quote } = require('./data');
const { matchLines } = require('../lines');
const { Side: Pair, walkTwo, placeToLook } = require('../walk');
const { TapeView } = require('./view');

const FACTS = new Map([[OP.w, 'w'], [OP.q, 'q'], [OP.p, 'p'], [OP.o, 'o'], [OP.d, 'd'], [OP.z, 'z'], [OP.P, 'P'], [OP.E, 'P'], [OP.y, 'q']]);
const INSIDE = /^[odz]$/;                                     // these change the content of an object

class Side extends Pair {
  constructor(run) {
    super(run);
    this.p = run.journey; this.t = this.p.tape; this.root = run.about.root; this.texts = new Map(); this.view = null;
    for (const [f, text] of Object.entries(run.sources || {})) this.texts.set(this.rel(f), text.split('\n'));
  }
  /** A generator that waits for ever has no end, but the program did not stop there */
  stopped(call) { const c = this.p.calls[call]; return !!c && c.end < 0 && !c.asleep; }
  rel(file) { return path.relative(this.root, file); }
  eventsOf(n, f) { const { p } = this, end = p.endOf(n); for (let e = p.steps[n].event; e <= end; e++) if (p.stepOf[e] === n) f(e, this.t.op[e]); }
  /** What happened in this step: [{ k, name, on, raw, e }] */
  facts(n) {
    const out = [], { t, p } = this, c = p.calls[p.steps[n].call];
    this.eventsOf(n, (e, o) => {
      const k = FACTS.get(o);
      if (!k) return;
      const a = t.a[e], v = t.valueAt(e);
      if (k === 'w') { const s = p.sites.get(a); if (v[0] !== 'k' && v[0] !== 'm') out.push({ k, name: s.name, raw: v, e }); } else if (k === 'p') out.push({ k, name: (p.sites.get(c.site).params || [])[a] || '', raw: v, e }); else if (k === 'q') out.push({ k, name: '', raw: v, e });
      else if (k === 'P') out.push({ k, name: '', raw: 's' + v, e }); else if (k === 'z') out.push({ k, name: '', on: a, raw: 'i' + v, e });
      else out.push({ k, name: t.key[e] >= 0 ? t.keyAt(e) : v, on: a, raw: k === 'd' ? 'u' : v, e });
    });
    const inSet = f => INSIDE.test(f.k) && (p.objects.get(f.on) || {}).kind === 'set';       // a set has no order: the same things can come in another order in every run
    for (let i = 0; i < out.length; i++) if (inSet(out[i])) { let j = i; while (j < out.length && inSet(out[j]) && out[j].on === out[i].on) j++; out.splice(i, j - i, ...out.slice(i, j).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))); i = j - 1; }
    return out;
  }
  /** Everything that was calculated in this step, with the line on which it stands */
  parts(n) { const out = [], { t, p } = this; this.eventsOf(n, (e, o) => { if (o === OP.v || o === OP.a) { const s = p.sites.get(t.a[e]), v = t.valueAt(e); if (s.kind !== 'const' && v[0] !== 'k' && v[0] !== 'm') out.push({ line: s.line, raw: v }); } }); return out; }
  reads(n) { const out = [], { t, p } = this; this.eventsOf(n, (e, o) => { if (o === OP.v || o === OP.a) { const s = p.sites.get(t.a[e]), v = t.valueAt(e); if (s.kind !== 'const' && !/^[okm]/.test(v)) out.push({ k: 'v', name: '', site: s, raw: v, e }); } }); return out; }
  /** A new list without a name: the text that made it, for example word.split('=') */
  named(n, object) { let out = ''; const { t, p } = this; this.eventsOf(n, (e, o) => { if (!out && (o === OP.v || o === OP.a) && t.valueAt(e) === 'o' + object) out = p.sites.text(p.sites.get(t.a[e])); }); return out.length > 40 ? '' : out; }
  /** The last line of a statement. Of "if" and "for" only the head counts, not the block below */
  lastLine(step) {
    const s = this.p.sites.get(step.site);
    if (!s) return step.line;
    if (s.kind === 'line') return s.endLine;
    const head = this.p.sites.get(s.test || s.value);
    return ['if', 'while', 'for'].includes(s.kind) && head ? head.endLine : step.line;
  }
  look() { if (!this.view) this.view = new TapeView(this.run); return this.view; }
}

/** Walks through both runs. The same answer as walk() in ../compare.js */
function walk(a, b, { ignore = new Set(), most = 40, pair = null } = {}) {
  const A = new Side(a), B = new Side(b), known = new Map(), toB = new Map(), toA = new Map(), loose = a.about.language === 'python';
  const match = f => { let m = known.get(f); if (!m) known.set(f, m = B.texts.has(f) ? matchLines(A.texts.get(f) || [''], B.texts.get(f)) : { to: [], changed: new Set() }); return m; };
  const lineIn = n => { const s = A.p.steps[n]; return match(A.rel(s.file)).to[s.line] || 0; };
  const together = (n, m) => { const s = A.p.steps[n], t = B.p.steps[m]; return A.rel(s.file) === B.rel(t.file) && lineIn(n) === t.line && (s.how === 'back') === (t.how === 'back'); };
  const newLine = m => { const t = B.p.steps[m]; return match(B.rel(t.file)).changed.has(t.line); };

  const twins = (x, y, e, f) => {                              // is object x of the first run the object y of the second one?
    if (toB.get(x) === y) return true;
    const p = A.p.objects.get(x), q = B.p.objects.get(y), old = toB.has(x) || toA.has(y);
    // Python uses the memory of an old object again for a new one, and then we may give both the same number. Then only the content tells us more
    if (old && (!loose || !p || !q || p.type !== q.type)) return false;
    if (old && A.look().d.object(p, e, 300, 3) !== B.look().d.object(q, f, 300, 3)) return false;
    toA.delete(toB.get(x)); toB.delete(toA.get(y)); toB.set(x, y); toA.set(y, x);
    return !p || !q || (p.type === q.type && p.kind === q.kind);
  };
  // The folder /shop and our copy of the older version are the same folder for us. A long text is cut off, and then it can end at another letter
  const plain = (raw, side) => raw.replace(/^S\d+ /, 'S').split(side.root).join('~'), sameText = (x, y) => { if (!x.includes(A.root) || !y.includes(B.root)) return false; const a = plain(x, A), b = plain(y, B), n = x[0] === 'S' || y[0] === 'S' ? Math.min(a.length, b.length) - 1 : 1e9; return a.slice(0, n) === b.slice(0, n); };
  const sameRaw = (x, y, e, f) => (x[0] === 'o' && y[0] === 'o' ? twins(+x.slice(1), +y.slice(1), e, f) : x === y || (/^[sSr]/.test(x) && /^[sSr]/.test(y) && sameText(x, y)));
  const same = (f, g) => { const on = f.on === undefined || twins(f.on, g.on, f.e, g.e), raw = sameRaw(f.raw, g.raw, f.e, g.e); return on && raw && (f.k === 'w' || f.name === g.name || sameRaw(f.name || ' ', g.name || ' ', f.e, g.e)); };

  /** Which fact of the first run belongs to which fact of the second one? */
  const pairs = (x, y) => {
    if (x.length === y.length && x.every((f, i) => f.k === y[i].k)) return x.map((f, i) => [f, y[i]]);
    const left = new Map(), key = f => f.k + ' ' + (f.k === 'w' || f.k === 'p' ? f.name : ''), out = [];
    for (const g of y) { const l = left.get(key(g)); if (l) l.push(g); else left.set(key(g), [g]); }
    for (const f of x) { const l = left.get(key(f)); if (l && l.length) out.push([f, l.shift()]); }
    return out;
  };
  const values = (n, m, add) => {
    if (pair) pair(n, m);
    // The content of a tuple and the content of another list are no pair: one side saw a thing for the first time here, the other side knew it already
    const strange = ([f, g]) => { if (!INSIDE.test(f.k)) return false; const p = A.p.objects.get(f.on), q = B.p.objects.get(g.on); return !!p && !!q && (p.type !== q.type || p.kind !== q.kind); };
    const all = pairs(A.facts(n), B.facts(m)).filter(x => !strange(x)), wrong = all.filter(([f, g]) => !same(f, g));       // look at all of them: that is how we learn which objects belong together
    if (wrong.length) {
      let [f, g] = wrong[0];
      if (INSIDE.test(f.k)) {                                  // the content of a new list: the variable that gets this list says more
        const whole = all.find(([p, q]) => p.e > f.e && /^[wqp]$/.test(p.k) && p.raw === 'o' + f.on && q.raw === 'o' + g.on);
        if (whole) [f, g] = whole;
      }
      // Python gives new things the memory of old ones, so "another thing" is not sure. If both look the same, there is nothing to show: a real difference inside will come up when it is used
      if (loose && f.k !== 'p' && alike(f, g)) return newLine(m) || quietReads(n, m, add);
      if (f.k === 'p') { const x = A.p.calls[A.p.steps[n].call], y = B.p.calls[B.p.steps[m].call], from = A.by[x.id], to = B.by[y.id]; if (from >= 0 && to >= 0 && x.parent >= 0) return add('value', from, to, { ea: f.e, eb: g.e, given: y.fn, fa: f, fb: g }); }       // an argument: the line that calls is the interesting one
      const moved = f.k === 'o' && f.name !== g.name && f.raw === g.raw && toB.get(f.on) === g.on;
      return add('value', n, m, { ea: f.e, eb: g.e, fa: f, fb: g, moved });
    }
    return newLine(m) || quietReads(n, m, add);
  };
  const alike = (f, g) => { if (f.name !== g.name) return false; if (f.raw[0] !== 'o' || g.raw[0] !== 'o') return f.raw === g.raw; const p = A.p.objects.get(+f.raw.slice(1)), q = B.p.objects.get(+g.raw.slice(1)); return !!p && !!q && p.type === q.type && A.look().d.object(p, f.e, 300, 3) === B.look().d.object(q, g.e, 300, 3); };
  const quietReads = (n, m, add) => {
    const x = A.reads(n), y = B.reads(m), k = x.length === y.length ? x.findIndex((f, i) => !sameRaw(f.raw, y[i].raw, f.e, y[i].e)) : -1;       // nothing was set, but something that was read is different
    return k < 0 || add('value', n, m, { ea: x[k].e, eb: y[k].e, fa: x[k], fb: y[k] });
  };
  /** One statement can have many lines. On which of them is the first other value? 0: we do not know */
  const lineInside = (n, m) => {
    const x = A.parts(n), y = B.parts(m), s = B.p.steps[m], k = y.findIndex((f, i) => x[i] && (f.raw[0] === 'o' && x[i].raw[0] === 'o' ? toB.has(+x[i].raw.slice(1)) && toB.get(+x[i].raw.slice(1)) !== +f.raw.slice(1) : !sameRaw(x[i].raw, f.raw, 0, 0)));
    return k >= 0 && y[k].line > s.line ? y[k].line : 0;
  };
  const keyOf = n => { const s = A.p.steps[n]; return `${A.rel(s.file)}:${s.line}`; };
  return { ...walkTwo(A, B, { together, values, keyOf, ignore, most }), match, lineInside, toA, A, B };
}

// ---------------------------------------------------------------- what people see

/** The name and the value of one fact. both: the plain texts of the two sides. In long texts we show the part that is different. */
function tell(side, f, other, n) {
  const { p } = side, view = side.look(), { d } = view, s = f.k === 'v' ? f.site : null, c = p.calls[p.steps[n].call];
  const says = f.k === 'q' || f.k === 'P';                      // "total() gives back 3": no = here
  let name = f.name, raw = f.raw, e = f.e;
  if (f.k === 'v') name = p.sites.text(s); else if (f.k === 'q') name = `${c.fn}() gives back`; else if (f.k === 'P') name = 'it prints'; else if (INSIDE.test(f.k)) {
    const x = p.objects.get(f.on), key = f.k === 'o' || f.k === 'd' ? p.key(f.name) : undefined, w = [...c.vars].find(([, l]) => { for (let i = l.length - 3; i >= 0; i -= 3) if (l[i] <= e) return p.raw(l[i + 1]) === 'o' + f.on; return false; }), made = w ? null : side.named(n, f.on), home = w ? w[0] : made || (x ? x.type : '');
    if (f.k === 'z' || key === undefined || !x) { name = home; raw = 'o' + f.on; e = p.endOf(n); } else name = home + view.r.nameOf(x, key);
  }
  const v = d.parse(raw), w = other && d.parse(other.raw);
  if (v.kind === 'text' && w && w.kind === 'text' && v.plain && w.plain) {
    let i = 0;
    while (i < v.plain.length && v.plain[i] === w.plain[i]) i++;
    if (Math.max(v.plain.length, w.plain.length) > 60) { const from = Math.max(0, i - 24), end = v.plain.length > from + 60; return { name, says, value: d.value(raw, e, name).text.startsWith('••') ? 'hidden' : (from ? '…' : '') + quote(v.plain.slice(from, from + 60)) + (end ? '…' : '') }; }
  }
  return { name, says, value: d.text(raw, e, name, 70) };
}

/** Makes plain data for the terminal and the screen: the same form as for C */
function describe(w) {
  const { A, B, match } = w, sides = [A, B];
  const one = (k, n, next, f, other, end) => {
    if (n < 0) return null;
    const side = sides[k], view = side.look(), { steps } = side.p, step = view.ask('step', { n }), text = q => (view.lines(steps[q].file)[steps[q].line - 1] || '').trim();
    const out = { step: n, file: step.file, line: step.line, text: text(n), fn: step.fn, say: step.say, left: next < 0 && !end && !side.p.calls[steps[n].call].ok, next: next >= 0 ? { step: next, file: view.short(steps[next].file), line: steps[next].line, text: text(next) } : null, stops: !!end };
    if (f) Object.assign(out, tell(side, f, other, side.p.stepOf[f.e] >= 0 ? side.p.stepOf[f.e] : n));
    return out;
  };
  return w.list.map(d => {
    const x = one(0, d.a, d.nextA, d.fa, d.fb, d.endA), y = one(1, d.b, d.nextB, d.fb, d.fa, d.endB), stepB = n => (n >= 0 ? B.p.steps[n] : null), old = d.nextA >= 0 ? A.p.steps[d.nextA] : null;
    if (!x && !y) return null;
    const isNew = s => !!s && match(B.rel(s.file)).changed.has(s.line), look = placeToLook(d, x, y, { isNew: q => isNew(stepB(q === 'next' ? d.nextB : d.b)), gone: !!old && !match(A.rel(old.file)).to[old.line] });
    let inside = d.kind === 'value' && !d.given && y ? w.lineInside(d.a, d.b) : 0;
    // A statement with many lines, and one of them was changed: this is the line to look at
    if (d.kind === 'value' && !d.given && y && !look.changed) {
      const s = stepB(d.b), { changed } = match(B.rel(s.file)), end = B.lastLine(s);
      if (!changed.has(inside)) for (let l = s.line; l <= end; l++) if (changed.has(l) && (B.look().lines(s.file)[l - 1] || '').trim()) { inside = l; break; }
      if (inside && changed.has(inside)) look.changed = true;
    }
    if (inside) { look.at.line = inside; look.at.text = (B.look().lines(B.p.steps[d.b].file)[inside - 1] || '').trim(); }
    if (d.moved) { x.place = `place ${d.fa.name}`; y.place = `place ${d.fb.name}`; }
    if (!d.moved && x && y && x.value !== undefined && x.value === y.value) { x.value = y.value = null; }       // two things that look the same, but are not: we do not write "3 against 3"
    return { kind: d.kind, a: x, b: y, given: d.given, moved: !!d.moved, ...look };
  }).filter(Boolean);
}

/** Is there a set that holds more than numbers and texts? */
function noOrder(run) { const { objects, tape } = run.journey; for (const x of objects.values()) if (x.kind === 'set' && x.fields.size > 1) for (const k of x.fields.keys()) if (!/^[sSifTFn]/.test(tape.words[k])) return true; return false; }

module.exports = { walk, describe, noOrder };
