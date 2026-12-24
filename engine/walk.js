'use strict';
// Goes through two runs at the same time, call by call and step by step. It knows no language: what "the same value" means is told by the caller.
const TOGETHER = 3, NEAR = 400, FAR = 50000;                   // after another way: 3 equal steps, and we say "they are together again"

/** One side: the steps of every call, and the calls that every call made */
class Side {
  constructor(run) {
    this.run = run; this.j = run.journey; this.steps = new Map(); this.kids = new Map();
    const put = (map, key, x) => { const l = map.get(key); if (l) l.push(x); else map.set(key, [x]); };
    this.j.steps.forEach((s, n) => put(this.steps, s.call, n));
    for (const c of this.j.calls) put(this.kids, c.parent, c.id);
    this.by = this.j.calls.map(c => this.madeBy(c));
  }
  /** The step of the parent that made this call. In f(g(x)) the last step before f() can be a step inside of g() */
  madeBy(c) {
    const l = this.steps.get(c.parent) || [];
    let lo = 0, hi = l.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (l[m] <= c.by) lo = m + 1; else hi = m; }
    return lo ? l[lo - 1] : -1;
  }
  stopped(call) { const c = this.j.calls[call]; return !!c && c.end < 0; }
  get last() { return this.j.steps.length - 1; }
  /** The step that comes after this call */
  after(call) { const c = this.j.calls[call]; return c.end < 0 ? -1 : this.j.steps.findIndex(s => s.event > c.end); }
}

/**
 * @param {Side} A  @param {Side} B
 * @param {{together: (n: number, m: number) => boolean, values: (n: number, m: number, add: any) => boolean, keyOf: (n: number) => string, ignore: Set<string>, most: number}} o
 * @returns {{list: {kind: 'value'|'way'|'end', a: number, b: number, nextA: number, nextB: number, ea: number, eb: number, key: string}[], short: boolean}}
 */
function walkTwo(A, B, { together, values, keyOf, ignore, most }) {
  const list = [], told = new Set();
  let short = false;
  const add = (kind, n, m, more = {}) => {
    const key = `${kind === 'value' ? 'v' : 'w'}:${keyOf(Math.max(0, n))}`;
    if (told.has(key)) return list.length < most;              // every line only once: the first time is the one that counts
    told.add(key);
    if (!ignore.has(key)) list.push({ kind, a: n, b: m, nextA: -1, nextB: -1, ea: -1, eb: -1, ...more, key });
    return list.length < most;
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
    while (f.p < f.ka.length && A.by[f.ka[f.p]] <= n) { if (A.by[f.ka[f.p]] === n) x.push(f.ka[f.p]); f.p++; }
    while (f.q < f.kb.length && B.by[f.kb[f.q]] <= m) { if (B.by[f.kb[f.q]] === m) y.push(f.kb[f.q]); f.q++; }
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
        if ((endA && A.j.rec.short) || (endB && B.j.rec.short)) short = true;
        else if (endA !== endB) add('end', endA ? A.last : f.n, endB ? B.last : f.m, { nextA: endA ? -1 : doneA ? A.after(f.ca) : f.sa[f.i], nextB: endB ? -1 : doneB ? B.after(f.cb) : f.sb[f.j], endA, endB });
        break;
      }
      if (doneA !== doneB) go = add('way', f.n, f.m, { nextA: doneA ? -1 : f.sa[f.i], nextB: doneB ? -1 : f.sb[f.j] });
      stack.pop();
      continue;
    }
    const n = f.sa[f.i], m = f.sb[f.j];
    if (together(n, m)) { f.n = n; f.m = m; f.i++; f.j++; go = values(n, m, add); if (go) callsOf(f, n, m); continue; }
    go = add('way', f.n, f.m, { nextA: n, nextB: m });
    const at = go && meet(f.sa, f.i, f.sb, f.j);
    if (at) [f.i, f.j] = at; else { f.i = f.sa.length; f.j = f.sb.length; if (go && !A.stopped(f.ca) && !B.stopped(f.cb)) stack.pop(); }
  }
  return { list, short };
}

/** The place to look at for one difference: a new line, or a line that is gone, or the last line that both had */
function placeToLook(d, x, y, { isNew, gone }) {
  const added = d.kind !== 'value' && isNew('next'), removed = d.kind !== 'value' && gone, here = isNew('here');
  const at = d.kind === 'way' && !here && (added ? y && y.next : removed ? x && x.next : null) || y || x;
  return { at: { step: at.step, file: at.file, line: at.line, text: at.text, old: removed && !added && !here }, changed: here, added, removed };
}

module.exports = { Side, walkTwo, placeToLook };
