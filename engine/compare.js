'use strict';
// Walks through two runs at the same time and writes down where they are different. It never guesses:
// a difference is a value that is not the same at the same place, or another line that comes next.
const fs = require('fs');
const path = require('path');
const source = require('./source');
const { KIND } = require('./recording');
const { variables, sizeOf } = require('./dwarf');
const { matchLines } = require('./lines');
const { findVersion, takeOut } = require('./git');
const { follow, openRun } = require('./session');
const { BuildError } = require('./build');
const { View } = require('./view');
const { Picture } = require('./picture');
const { isSecret } = require('./secrets');
const { LOAD, STORE, COPY } = KIND;

const MOST = 40;                                               // more differences do not help anybody
const TOGETHER = 3, NEAR = 400, FAR = 50000;                   // after another way: 3 equal steps, and we say "they are together again"

// ---------------------------------------------------------------- one side

class Side {
  constructor(run) {
    this.run = run; this.j = run.journey; this.steps = new Map(); this.kids = new Map();
    const put = (map, key, x) => { const l = map.get(key); if (l) l.push(x); else map.set(key, [x]); };
    this.j.steps.forEach((s, n) => put(this.steps, s.call, n));
    for (const c of this.j.calls) put(this.kids, c.parent, c.id);
    const r = this.j.rec;
    this.isPlace = (hi, lo) => (hi >= 0x5000 && hi < 0x8000) || (hi * 4294967296 + lo >= r.low && hi * 4294967296 + lo < r.high);
  }
  read() { source.remember(this.run.sources); return this; }
  events(n) { const { kind, codes, where } = this.j.rec; return this.j.eventsOf(n).filter(e => (kind[e] === LOAD || kind[e] === STORE || kind[e] === COPY) && codes[where[e]]); }
  /** Where inside its array, block or variable is this address? The address itself is different in every run, this is not. */
  spot(a, e) {
    const { j } = this, b = j.blockAt(a, e);
    if (b) return { what: 'block', size: b.size, off: a - b.addr };
    const g = j.globalAt(a);
    if (g) return { what: g.name, size: g.size, off: a - g.addr };
    for (let c = j.callAt(e), k = 0; c >= 0 && k < 50; c = j.calls[c].parent, k++) {
      const { die, frame } = j.calls[c], v = die && frame && a < frame && variables(die).find(x => x.local && a >= frame + x.die.frame && a < frame + x.die.frame + sizeOf(x.type));
      if (v) return { what: v.name, size: sizeOf(v.type), off: a - frame - v.die.frame };
    }
    return null;
  }
  stopped(call) { const c = this.j.calls[call]; return !!c && c.end < 0; }
  get last() { return this.j.steps.length - 1; }
}

// Both sides use the same array (or block), but not the same place in it
function movedInside(A, x, e, B, y, f) {
  const p = A.spot(x, e), q = p && B.spot(y, f);
  return !!q && p.what === q.what && p.size === q.size && p.off !== q.off;
}

// The same value? An address is another number in every run. So of two addresses we only compare the place inside the array or block.
function sameValue(A, e, B, f) {
  const a = A.j.rec, b = B.j.rec;
  if (a.kind[e] === COPY || b.kind[f] === COPY) {
    if (a.kind[e] !== b.kind[f]) return true;
    if (a.length(e) !== b.length(f) || a.isFill(e) !== b.isFill(f)) return false;
    if (a.isFill(e)) return a.hi[e] === b.hi[f];
    const x = a.bytes(e), y = b.bytes(f);
    if (!x || !y) return true;                                 // not kept: we cannot say that they are different
    if (x.equals(y)) return true;
    if (x.length !== y.length) return false;
    for (let q = 0; q < x.length; q += 8) {
      if (x.subarray(q, q + 8).equals(y.subarray(q, q + 8))) continue;
      if (q + 8 > x.length || !A.isPlace(x.readUInt32LE(q + 4), x.readUInt32LE(q)) || !B.isPlace(y.readUInt32LE(q + 4), y.readUInt32LE(q))) return false;
    }
    return true;
  }
  if (a.lo[e] === b.lo[f] && a.hi[e] === b.hi[f]) return true;
  if (a.size[e] !== b.size[f]) return true;                    // another type now: we cannot compare these
  return a.size[e] === 8 && A.isPlace(a.hi[e], a.lo[e]) && B.isPlace(b.hi[f], b.lo[f]) && !movedInside(A, a.number(e), e, B, b.number(f), f);
}

// ---------------------------------------------------------------- the walk

/**
 * @param {object} a  a run (from openRun)  @param {object} b
 * @param {{ignore?: Set<string>, most?: number}} [o]   ignore: places that are different in every run
 * @returns {{list: {kind: 'value'|'way'|'end', a: number, b: number, nextA: number, nextB: number, ea: number, eb: number, key: string}[], short: boolean, lines: any}}
 */
function walk(a, b, { ignore = new Set(), most = MOST } = {}) {
  const A = new Side(a), B = new Side(b), texts = new Map(), list = [], told = new Set();
  const match = file => { let m = texts.get(file); if (!m) texts.set(file, m = file in b.sources ? matchLines((a.sources[file] || '').split('\n'), b.sources[file].split('\n')) : { to: [], changed: new Set() }); return m; };
  const lineIn = n => { const s = A.j.steps[n]; return match(s.file).to[s.line] || 0; };                     // the line of an old step in the new text
  const together = (n, m) => { const s = A.j.steps[n], t = B.j.steps[m]; return s.file === t.file && lineIn(n) === t.line; };
  const newLine = m => { const t = B.j.steps[m]; return match(t.file).changed.has(t.line); };
  let short = false;

  const add = (kind, n, m, more = {}) => {
    const s = A.j.steps[Math.max(0, n)], key = `${kind === 'value' ? 'v' : 'w'}:${s.file}:${s.line}`;
    if (told.has(key)) return list.length < most;              // every line only once: the first time is the one that counts
    told.add(key);
    if (!ignore.has(key)) list.push({ kind, a: n, b: m, nextA: -1, nextB: -1, ea: -1, eb: -1, ...more, key });
    return list.length < most;
  };

  // strcmp() and memcmp() only promise "smaller, equal, bigger". The number itself can be another one in every run.
  const pairs = new Set(), sign = v => (v >> 31) - (-v >> 31);
  const compared = (n, e, f) => {
    const x = A.j.rec, y = B.j.rec, s = A.j.steps[n], v = x.lo[e] | 0, w = y.lo[f] | 0;
    if (x.size[e] !== 4 || y.size[f] !== 4 || sign(v) !== sign(w)) return false;
    if (/\b(mem|str|strn|strcase|strncase)cmp\s*\(|\bstrcoll\s*\(/.test(A.read() && source.line(s.file, s.line))) pairs.add(v + ':' + w);
    return pairs.has(v + ':' + w);
  };

  // Two steps on the same line: are the values the same?
  const values = (n, m) => {
    const changed = newLine(m), x = A.events(n), y = B.events(m), isWrite = side => e => side.j.rec.kind[e] !== LOAD;
    let u = x, v = y;
    if (changed || x.length !== y.length || x.some((e, i) => A.j.rec.kind[e] !== B.j.rec.kind[y[i]])) { u = x.filter(isWrite(A)); v = y.filter(isWrite(B)); if (u.length !== v.length) { u = u.slice(-1); v = v.slice(-1); } }
    let first = -1;
    for (let i = 0; i < Math.min(u.length, v.length); i++) {
      const e = u[i], f = v[i], write = isWrite(A)(e);
      if (sameValue(A, e, B, f)) {
        if (write && /[\]*]/.test(A.read().j.nameOf(e)) && movedInside(A, A.j.rec.addr[e], e, B, B.j.rec.addr[f], f)) return add('value', n, m, { ea: e, eb: f, moved: true });      // the same value, but written to another place
        continue;
      }
      if (compared(n, e, f)) continue;
      if (write) {                                             // a value that was set says more than one that was only read
        const x = A.j.calls[A.j.callAt(e)], y = B.j.calls[B.j.callAt(f)], given = !A.j.places[A.j.rec.where[e]].col && x.first === n && y.first === m && x.by >= 0 && y.by >= 0;
        return given ? add('value', x.by, y.by, { ea: e, eb: f, given: y.fn }) : add('value', n, m, { ea: e, eb: f });      // an argument: the line that calls is the interesting one
      }
      if (first < 0) first = i;
    }
    return first < 0 || add('value', n, m, { ea: u[first], eb: v[first] });
  };

  const again = (sa, i, sb, j) => {
    for (let k = 0; k < TOGETHER; k++) { const x = i + k < sa.length, y = j + k < sb.length; if (!x && !y) return k > 0; if (!x || !y || !together(sa[i + k], sb[j + k])) return false; }
    return true;
  };
  const meet = (sa, i, sb, j) => {                             // where do both sides come together again?
    for (let d = 1; d <= NEAR; d++) for (let p = 0; p <= d; p++) if (i + p < sa.length && j + d - p < sb.length && again(sa, i + p, sb, j + d - p)) return [i + p, j + d - p];
    for (let d = NEAR; d < FAR; d++) { if (i + d < sa.length && again(sa, i + d, sb, j)) return [i + d, j]; if (j + d < sb.length && again(sa, i, sb, j + d)) return [i, j + d]; if (i + d >= sa.length && j + d >= sb.length) break; }
    return null;
  };
  const frame = (ca, cb) => ({ ca, cb, sa: A.steps.get(ca) || [], sb: B.steps.get(cb) || [], ka: A.kids.get(ca) || [], kb: B.kids.get(cb) || [], i: 0, j: 0, p: 0, q: 0, open: [], n: -1, m: -1 });
  // The calls that step n made, against the calls that step m made
  const callsOf = (f, n, m) => {
    const x = [], y = [];
    while (f.p < f.ka.length && A.j.calls[f.ka[f.p]].by <= n) { if (A.j.calls[f.ka[f.p]].by === n) x.push(f.ka[f.p]); f.p++; }
    while (f.q < f.kb.length && B.j.calls[f.kb[f.q]].by <= m) { if (B.j.calls[f.kb[f.q]].by === m) y.push(f.kb[f.q]); f.q++; }
    let k = 0;
    while (k < x.length && k < y.length && A.j.calls[x[k]].fn === B.j.calls[y[k]].fn) k++;
    f.open = x.slice(0, k).map((c, i) => [c, y[i]]).reverse();
    if (k < x.length || k < y.length) f.later = [k < x.length ? A.j.calls[x[k]].first : -1, k < y.length ? B.j.calls[y[k]].first : -1];
  };

  const root = frame(-1, -1), stack = [root];
  const left = (B.kids.get(-1) || []).slice();                 // main(), and the first function of every thread. Threads can start in another order
  root.open = (A.kids.get(-1) || []).map(c => { const q = left.findIndex(x => B.j.calls[x].fn === A.j.calls[c].fn); return q < 0 ? null : [c, left.splice(q, 1)[0]]; }).filter(Boolean).reverse();
  for (let go = true; go && stack.length;) {
    const f = stack[stack.length - 1];
    if (f.open.length) { const [x, y] = f.open.pop(), g = frame(x, y); g.n = f.n; g.m = f.m; callsOf(g, -1, -1); stack.push(g); continue; }
    if (f.later) { const [x, y] = f.later; f.later = null; go = add('way', f.n, f.m, { nextA: x, nextB: y }); continue; }
    const doneA = f.i >= f.sa.length, doneB = f.j >= f.sb.length;
    if (doneA || doneB) {
      const endA = doneA && f.ca >= 0 && A.stopped(f.ca), endB = doneB && f.cb >= 0 && B.stopped(f.cb);
      if (endA || endB) {
        if ((endA && a.journey.rec.short) || (endB && b.journey.rec.short)) short = true;
        else if (endA !== endB) add('end', endA ? A.last : f.n, endB ? B.last : f.m, { nextA: endA ? -1 : doneA ? after(A, f.ca) : f.sa[f.i], nextB: endB ? -1 : doneB ? after(B, f.cb) : f.sb[f.j], endA, endB });
        break;
      }
      if (doneA !== doneB) go = add('way', f.n, f.m, { nextA: doneA ? -1 : f.sa[f.i], nextB: doneB ? -1 : f.sb[f.j] });
      stack.pop();
      continue;
    }
    const n = f.sa[f.i], m = f.sb[f.j];
    if (together(n, m)) { f.n = n; f.m = m; f.i++; f.j++; go = values(n, m); if (go) callsOf(f, n, m); continue; }
    go = add('way', f.n, f.m, { nextA: n, nextB: m });
    const at = go && meet(f.sa, f.i, f.sb, f.j);
    if (at) [f.i, f.j] = at; else { f.i = f.sa.length; f.j = f.sb.length; if (go && !A.stopped(f.ca) && !B.stopped(f.cb)) stack.pop(); }
  }
  return { list, short, match, A, B };
}
// The step that comes after this call
function after(side, call) { const c = side.j.calls[call]; return c.end < 0 ? -1 : side.j.steps.findIndex(s => s.event > c.end); }

// ---------------------------------------------------------------- what people see

/** Makes plain data for the terminal and the screen. */
function describe(w, labels) {
  const { A, B, match } = w, views = [A, B].map(s => s.read() && new View(s.run));
  const one = (k, n, next, e, end) => {
    const side = [A, B][k].read(), view = views[k], { j } = side;
    if (n < 0) return null;
    const step = view.ask('step', { n }), text = p => source.line(j.steps[p].file, j.steps[p].line).trim();
    const out = { step: n, file: step.file, line: step.line, text: text(n), fn: step.fn, say: step.say, next: next >= 0 ? { step: next, file: view.short(j.steps[next].file), line: j.steps[next].line, text: text(next) } : null, stops: !!end };
    if (e >= 0) { const v = valueOf(view, j.stepOf[e] >= 0 ? j.stepOf[e] : n, e); out.name = v.name; out.value = v.text; }
    return out;
  };
  return w.list.map(d => {
    const x = one(0, d.a, d.nextA, d.ea, d.endA), y = one(1, d.b, d.nextB, d.eb, d.endB), s = d.b >= 0 && B.j.steps[d.b], next = d.nextB >= 0 && B.j.steps[d.nextB], old = d.nextA >= 0 && A.j.steps[d.nextA];
    const isNew = p => !!p && match(p.file).changed.has(p.line);
    const added = d.kind !== 'value' && isNew(next), removed = d.kind !== 'value' && !!old && !match(old.file).to[old.line];
    const at = d.kind === 'way' && !isNew(s) && (added ? y && y.next : removed ? x && x.next : null) || y || x;            // the place to look at: a new line, or a line that is gone, or the last common one
    if (d.moved) for (const [q, side, e] of [[x, A, d.ea], [y, B, d.eb]]) { const p = side.spot(side.j.rec.addr[e], e), size = Math.min(8, side.j.rec.size[e]); q.place = p.off % size ? `byte ${p.off}` : `place ${p.off / size}`; }
    return { kind: d.kind, a: x, b: y, at: { step: at.step, file: at.file, line: at.line, text: at.text, old: removed && !added && !isNew(s) }, given: d.given, moved: !!d.moved, changed: isNew(s), added, removed };
  }).filter(d => d.a || d.b);
}
function valueOf(view, n, e) {
  const { j, story } = view, r = j.rec, call = j.calls[j.callAt(e)], a = r.addr[e], picture = new Picture(j, n);
  let name = j.nameOf(e), type;
  if (!name || !j.places[r.where[e]].col) { const v = call && call.die && variables(call.die).find(x => x.local && call.frame + x.die.frame === a); if (v) { name = v.name; type = v.type; } }
  if (r.kind[e] === COPY) {
    const bytes = r.length(e) > 1 << 16 ? null : r.bytes(e);
    if (!bytes) return { name: source.filledArgument(j.at(e).file, j.at(e).line, j.places[r.where[e]].col, 0) || name, text: null };
    const text = bytes.toString('utf8').replace(/\0[\s\S]*$/, '');
    name = source.filledArgument(j.at(e).file, j.at(e).line, j.places[r.where[e]].col, 0) || name;
    return { name, text: isSecret(name, text) ? 'hidden' : /^[\t\n\r -~]+$/.test(text) ? JSON.stringify(text.slice(0, 80)) : null };
  }
  const v = type ? story.value(e, picture, type, name) : story.value(e, picture);
  return { name, text: isSecret(name, '') ? 'hidden' : v ? v.text : String(r.big(e)) };
}

// The first line of the output that is not the same
function outputs(a, b) {
  if (a === b) return { same: true };
  const x = a.replace(/\n$/, '').split('\n'), y = b.replace(/\n$/, '').split('\n'), i = x.findIndex((l, k) => l !== y[k]), n = i < 0 ? x.length : i;
  return { same: false, line: n + 1, a: a && n < x.length ? x[n].slice(0, 200) : null, b: b && n < y.length ? y[n].slice(0, 200) : null };
}

/** Compares two opened runs. again: one more run of the first side, to find values that change in every run. */
function compareRuns(a, b, { labels, mode, again = null }) {
  const ignore = new Set();
  if (again) for (const d of walk(a, again, { most: 500 }).list) ignore.add(d.key);
  const w = walk(a, b, { ignore }), list = describe(w, labels);
  let first = 0;
  if (mode === 'inputs') {                                     // the inputs are different, so of course some values are. The first other way says more
    const isEmpty = d => d.kind === 'value' && d.a.value !== d.b.value && (d.a.value === 'NULL' || d.b.value === 'NULL');
    first = Math.max(0, list.findIndex(d => d.kind !== 'value' || isEmpty(d)));
  }
  return { version: 1, mode, labels, first, list, output: outputs(a.stdout, b.stdout), short: w.short, noise: ignore.size, steps: [a.journey.steps.length, b.journey.steps.length], touched: a.journey.rec.touched || b.journey.rec.touched };
}

// ---------------------------------------------------------------- the three ways to compare

function onlyC(language) { if (language) throw new BuildError(`I cannot compare two runs of a ${require('./tape/languages').LANGUAGES[language].name} program yet. This works for C and C++.`); }

/**
 * @param {object} o   like follow(), and:
 * @param {'inputs'|'before'|'run'} o.mode
 * @param {string[]} [o.good]  @param {string[]} [o.bad]     the words that are only for one side
 * @param {string|Buffer} [o.goodInput]  @param {string|Buffer} [o.badInput]
 * @param {string} [o.before]    a version in git, for example HEAD
 * @param {string} [o.run]       the folder of a saved run
 */
async function compare(o) {
  if (o.mode !== 'run') onlyC(require('./build').detect(o.targets, o.cwd || process.cwd()).language);
  const state = o.onState || (() => {}), go = async (what, more) => {
    const r = await follow({ ...o, onState: s => state(s, what), first: true, deep: false, onOutput: undefined, onBuild: undefined, ...more });
    if (r.card.status === 'build_failed') throw Object.assign(new BuildError(`${what === 'before' ? 'The older version' : 'The program'} could not be built: ${r.card.why}`), { output: r.output });
    return { ...r, sources: JSON.parse(fs.readFileSync(path.join(r.folder, 'sources.json'), 'utf8')), stdout: r.result.stdout, id: path.basename(r.folder) };
  };
  const args = o.args || [], input = o.input === undefined ? '' : o.input, join = l => l.map(w => (/^[\w./=:+-]+$/.test(w) ? w : `'${w}'`)).join(' ');
  let a, b, labels, twice;
  if (o.mode === 'inputs') {
    a = await go('good', { args: [...args, ...o.good], input: o.goodInput === undefined ? input : o.goodInput });
    b = await go('bad', { args: [...args, ...o.bad], input: o.badInput === undefined ? input : o.badInput });
    labels = [join(o.good) || 'input that works', join(o.bad) || 'other input'];
    twice = { args: [...args, ...o.good], input: o.goodInput === undefined ? input : o.goodInput };
  } else if (o.mode === 'before') {
    let version, folder;
    const project = require('./build').detect(o.targets, o.cwd || process.cwd());
    version = findVersion(project.root, o.before || 'HEAD'); folder = await takeOut(project.root, version);
    const name = `${o.before || 'HEAD'} ${version.id.slice(0, 7)}`, old = { source: folder, folder: 'before', name, top: version.top };
    twice = { args, input, version: () => old };
    a = await go('before', twice); b = await go('now', { args, input });
    labels = [`before (${name})`, 'now'];
  } else {
    a = openRun(o.run); a.id = path.basename(o.run); onlyC(a.about.language);
    if (!a.journey) throw new BuildError('That run has no recording.');
    if (a.journey.rec.lost) throw new BuildError('The beginning of that run was not kept, because it was very long. So it cannot be compared.');
    const file = path.join(o.run, 'input.txt');
    b = await go('now', { targets: a.about.targets, args: a.about.args, cwd: a.about.cwd, input: fs.existsSync(file) ? fs.readFileSync(file) : '' });
    labels = [`run of ${new Date(a.about.date).toLocaleString()}`, 'now'];
  }
  if (!a.sources) a.sources = {};
  state('compare');
  let result = compareRuns(a, b, { labels, mode: o.mode });
  // Are some of these values different in every run (the time, random numbers)? Then the same run a second time shows it.
  if (twice && result.list.length && !result.touched) {
    const again = await go('again', twice);
    state('compare');
    if (walk(a, again, { most: 500 }).list.length) result = compareRuns(a, b, { labels, mode: o.mode, again });
    fs.rmSync(again.folder, { recursive: true, force: true });
  }
  result.runs = [a.id, b.id]; result.cards = [a, b].map(r => ({ status: r.card.status, why: r.card.why || '', seconds: r.about.seconds }));
  [a, b].forEach((r, side) => fs.writeFileSync(path.join(r.folder, 'compare.json'), JSON.stringify({ ...result, side }), { mode: 0o600 }));      // the screen can show both sides
  return { result, a, b };
}

module.exports = { compare, compareRuns, walk };
