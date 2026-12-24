'use strict';
// Plays the diary once from the beginning to the end and finds: calls, steps (one line each), loops, and every value that a variable or an object ever had.
// After this, "what was x at step 17?" is only a search in a sorted list. Nothing here knows a language.
const path = require('path');
const { Tape, OP } = require('./read');

const nameOf = param => param.replace(/^(\*+|\.\.\.)/, '');      // *rest in Python, ...rest in JavaScript

const after = (list, e, wide) => { let lo = 0, hi = list.length / wide; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m * wide] <= e) lo = m + 1; else hi = m; } return lo - 1; };      // the last entry that is not later than e

class Play {
  constructor(folder) {                                        // vias: the event of a call -> the functions of ours that started because of it
    const t = this.tape = new Tape(folder), n = t.n;
    this.sites = t.sites; this.n = n;
    this.calls = []; this.steps = []; this.loops = []; this.objects = new Map(); this.prints = []; this.throws = new Map(); this.changes = [];
    this.byRec = new Map(); this.modules = new Map(); this.vias = new Map(); this.stepOf = new Int32Array(n).fill(-1);
    this.uncaught = null; this.code = null; this.cut = false;
    this.threads = new Map([[0, -1]]); this.marks = new Map(); this.loopsAt = new Map();
    this.go(t, n);
    this.rec = { lost: t.lost, threads: this.threads.size, short: t.short };
    this.files = new Set(this.steps.map(s => s.file));
    this.index(t, n);
  }

  // ---------------------------------------------------------------- the events, one after the other

  go(t, n) {
    const { op, a } = t, { calls, steps } = this;
    let cur = -1, thread = 0, left = null, cause = -1, run = -1;
    const step = (e, how, k) => {                              // a new step in the call that runs now
      const c = calls[cur], s = this.sites.get(k) || this.sites.get(c.site), i = steps.push({ event: e, call: cur, site: k, file: this.sites.pathOf(s), line: s.line, how, back: -1, loop: -1 }) - 1;
      if (c.first < 0) c.first = i;
      c.last = i;
      return i;
    };
    const here = e => {                                        // we are in another call than the last step: one came back
      if (cur < 0 || (t.lost && e <= this.seam) || (steps.length && steps[steps.length - 1].call === cur)) return;
      const c = calls[cur];
      if (c.last < 0) { step(e, 'line', c.site); return; }
      const old = steps[c.last], i = step(e, 'back', old.site);
      steps[i].line = old.line; steps[i].loop = old.loop;
      if (left && left.to === cur) { if (left.waits >= 0) steps[i].waits = left.waits; else if (left.woke) steps[i].woke = true; else { steps[i].back = left.call; steps[i].slept = left.slept; } }
      left = null;
    };
    const leaveLoops = (c, k) => { while (c.loops.length && !(k && this.sites.inside(k, this.loops[c.loops[c.loops.length - 1]].site))) c.loops.pop(); };
    const loopOf = (c, k, e) => {
      const top = c.loops[c.loops.length - 1];
      if (top !== undefined && this.loops[top].site === k) return this.loops[top];
      const s = this.sites.get(k), l = { id: this.loops.length, site: k, call: cur, file: this.sites.pathOf(s), line: s.line, rounds: [], ended: false, last: -1, event: e, late: false };
      if (t.lost && calls[cur].at <= this.seam && !this.loopsAt.has(cur + ':' + k) && calls[cur].first >= 0 && this.sites.inside(steps[calls[cur].first].site, k)) l.late = true;      // a long run: it began before the part that we have, so nobody knows how many rounds there were
      this.loops.push(l); c.loops.push(l.id);
      const key = cur + ':' + k, same = this.loopsAt.get(key); if (same) same.push(l); else this.loopsAt.set(key, [l]);
      return l;
    };
    for (let e = 0; e < n; e++) {
      const o = op[e], k = a[e], c = cur >= 0 ? calls[cur] : null;
      // n, o, d and z that stand together belong to one change. Who made it? The library function that runs now, or somebody that we do not see
      if ((o === OP.n || o === OP.o || o === OP.d || o === OP.z) && run !== e - 1) { this.runStart = e; cause = c && c.pending.length && !c.pending[c.pending.length - 1].own ? c.pending[c.pending.length - 1].event : -1; }
      switch (o) {
        case OP.s: {
          if (!c) break;
          const s = this.sites.get(k);
          c.pending.length = 0;
          leaveLoops(c, k);
          if (s.kind === 'for') while (c.loops.length && this.loops[c.loops[c.loops.length - 1]].site === k) c.loops.pop();
          c.mark = step(e, 'line', k);
          left = null;
          break;
        }
        case OP.f: {
          if (!c) break;
          c.pending.length = 0;
          while (c.loops.length && this.loops[c.loops[c.loops.length - 1]].site !== k && this.sites.inside(this.loops[c.loops[c.loops.length - 1]].site, k)) c.loops.pop();
          const l = loopOf(c, k, e), last = steps[steps.length - 1], same = last && last.call === cur && last.site === k && last.how !== 'round' && !l.rounds.length;
          const i = same ? steps.length - 1 : step(e, 'round', k);
          steps[i].loop = l.id; steps[i].round = l.rounds.length; c.mark = i;
          l.rounds.push(i);
          left = null;
          break;
        }
        case OP.F: {
          if (!c) break;
          while (c.loops.length && this.loops[c.loops[c.loops.length - 1]].site !== k) c.loops.pop();
          const l = loopOf(c, k, e), last = steps[steps.length - 1], same = last && last.call === cur && last.site === k && !l.rounds.length;
          const i = same ? steps.length - 1 : step(e, 'end', k);
          steps[i].loop = l.id; l.ended = true; l.last = i; c.loops.pop();
          left = null;
          break;
        }
        case OP.t: {
          here(e);
          const s = this.sites.get(k);
          if (!c || s.kind !== 'while') break;
          const yes = t.valueAt(e) === '1', top = c.loops[c.loops.length - 1];
          if (!yes && !(top !== undefined && this.loops[top].site === k)) { steps[steps.length - 1].never = true; break; }
          const l = loopOf(c, k, e), i = steps.length - 1;
          steps[i].loop = l.id;
          if (yes) { steps[i].round = l.rounds.length; l.rounds.push(c.mark >= 0 && steps[c.mark].site === k ? c.mark : i); } else { l.ended = true; l.last = i; steps[i].how = steps[i].how === 'line' ? 'end' : steps[i].how; c.loops.pop(); }
          break;
        }
        case OP.e: {
          if (this.byRec.has(k)) break;                        // a long run: the second part begins with the calls that we know already
          const site = this.sites.get(+t.keyAt(e)) || null;
          if (!site) break;
          const last = c && !site.once ? c.pending[c.pending.length - 1] : null, by = last ? this.sites.get(last.site) : null, up = by && !(site.maker && !by.new && !by.above) ? last : null, id = calls.length, open = [], [outer, mark] = t.valueAt(e).split('\t');
          const call = { id, rec: k, fn: site.kind === 'module' ? path.basename(this.sites.pathOf(site)) : site.name, site: site.id, file: this.sites.pathOf(site), line: site.line, parent: cur, from: cur, depth: c ? c.depth + 1 : 0, at: e, end: -1, ok: false, own: true, thread,
            args: [], back: null, by: steps.length ? steps.length - 1 : -1, via: up ? up.event : -1, own_: up ? up.own : false, first: -1, last: -1, mark: -1, vars: new Map(), loops: open, pending: [], outer: this.byRec.get(+outer || -1) ?? -1, made: mark ? this.marks.get(+mark) : undefined, module: site.kind === 'module', yields: 0 };
          if (up) { up.kid = id; const l = this.vias.get(up.event); if (l) l.push(id); else this.vias.set(up.event, [id]); }
          calls.push(call); this.byRec.set(k, id); cur = id; left = null;
          if (site.kind === 'module') this.modules.set(site.file, id);
          else if (!t.lost || e > this.seam) call.mark = step(e, 'enter', site.id);
          break;
        }
        case OP.p: { if (!c) break; const s = this.sites.get(c.site), name = (s.params || [])[k]; if (name === undefined) break; c.args.push({ name, val: t.val[e], event: e }); this.put(c, nameOf(name), e, t.val[e], 0); break; }
        case OP.N: { if (c) this.put(c, t.keyAt(e), e, t.val[e], 0, true); break; }
        case OP.R: { this.seam = e; while (this.seam + 1 < n && [OP.e, OP.N, OP.n, OP.o, OP.z, OP.d, OP.U, OP.l, OP.T].includes(op[this.seam + 1])) this.seam++; break; }
        case OP.l: {
          const id = this.byRec.get(k), x = calls[id];
          if (!x) break;
          x.end = e; x.ok = t.keyAt(e) === '1' || t.valueAt(e) === '1';
          x.pending.length = 0;
          if (x.via >= 0 && x.parent >= 0 && this.sites.get(t.a[x.via]).constant) calls[x.parent].pending.pop();       // enum Size { LARGE(5) }: nobody gets this value back
          if (cur === id) { cur = x.from; left = { call: id, to: cur, slept: false }; }
          break;
        }
        case OP.y: { here(e); if (!c) break; c.yields++; c.asleep = true; c.gave = e; left = { call: cur, to: c.from, slept: true }; this.stepOf[e] = steps.length - 1; cur = c.from; continue; }
        case OP.r: {
          const id = this.byRec.get(k);
          if (k && id === undefined) break;
          if (t.val[e] >= 0 || t.key[e] >= 0) { calls[id].from = this.byRec.get(+(t.keyAt(e) || t.valueAt(e))) ?? -1; calls[id].asleep = false; calls[id].woke = true; left = { to: id, woke: true }; } else if (cur >= 0) left = { to: k ? id : -1, waits: cur };       // await: it sleeps, and the one who called it goes on
          cur = k ? id : -1;
          break;
        }
        case OP.T: { this.threads.set(thread, cur); thread = k; cur = this.threads.has(k) ? this.threads.get(k) : -1; if (!this.threads.has(k)) this.threads.set(k, -1); break; }
        case OP.c: { here(e); if (c) c.pending.push({ event: e, site: k, own: t.keyAt(e) === '1', kid: -1 }); break; }
        case OP.v: {
          here(e);
          if (!c) break;
          const s = this.sites.get(k);
          if (s.kind === 'call') { for (let i = c.pending.length - 1; i >= 0; i--) if (c.pending[i].site === k) { c.pending.length = i; break; } }
          if (s.kind === 'name') this.seen(c, s, e, t.val[e]);
          break;
        }
        case OP.a: here(e); break;
        case OP.w: { here(e); if (!c) break; const s = this.sites.get(k), x = this.owner(c, s); if (x && !(s.loop && this.until(c, s, e) < e)) this.put(x, s.name, e, t.valueAt(e) === 'u' ? -1 : t.val[e], k); break; }
        case OP.q: { here(e); if (c) c.back = { val: t.val[e], event: e, site: k }; break; }
        case OP.x: {
          if (this.throws.has(k)) break;
          const p = t.valueAt(e).split('\t'), more = JSON.parse(p.slice(4).join('\t')), f = this.sites.files[+p[2]];
          this.throws.set(k, { id: k, type: p[0], text: JSON.parse(p[1]), file: f ? f.path : '', line: +p[3], mro: more[0], ...more[1], event: e, call: cur, step: steps.length - 1, caught: -1 });
          break;
        }
        case OP.h: { if (!c) break; c.pending.length = 0; leaveLoops(c, k); c.mark = step(e, 'caught', k); const x = this.throws.get(+t.valueAt(e)); steps[c.mark].caught = +t.valueAt(e); if (x) x.caught = c.mark; left = null; break; }
        case OP.X: this.uncaught = this.throws.get(k) || null; break;
        case OP.Y: { const x = this.throws.get(k), v = t.keyAt(e); if (x && v) { x.test = JSON.parse(v); if (!this.red) this.red = x; } else if (x) x.thread = true; break; }
        case OP.P: case OP.E: here(e); this.prints.push(e); break;
        case OP.n: {
          here(e);
          const old = this.objects.get(k);
          if (!old) this.objects.set(k, { id: k, kind: t.keyAt(e), type: t.valueAt(e), born: e, fields: new Map(), sizes: [], order: [] }); else old.again = e;
          break;
        }
        case OP.o: case OP.d: case OP.z: {
          here(e);
          const x = this.objects.get(k);
          if (!x) break;
          const why = x.born >= this.runStart ? x.born : cause;
          if (o === OP.z) { const v = +t.valueAt(e), s = x.sizes; if (!s.length || s[s.length - 2] !== v) s.push(e, v, why); } else {
            const key = t.key[e] >= 0 ? t.key[e] : t.val[e], v = o === OP.d ? -1 : t.val[e];
            let f = x.fields.get(key);
            if (!f) { x.fields.set(key, f = []); x.order.push(key); }
            if (f.length && f[f.length - 2] === v && !(cause >= 0 && op[cause] === OP.W)) break;
            f.push(e, v, why);
            if (why !== x.born) this.changes.push(e);
          }
          break;
        }
        case OP.W: here(e); cause = e; run = e; break;
        case OP.U: here(e); cause = -1; run = e; break;
        case OP['.']: this.code = k; break;
        case OP['!']: this.cut = true; break;
        case OP.C: this.marks.set(k, e); break;
        default:
      }
      if (o === OP.n || o === OP.o || o === OP.d || o === OP.z) run = e; else if (o === OP.W || o === OP.U) this.runStart = e;
      this.stepOf[e] = steps.length - 1;
    }
    this.open = cur;
  }

  /** let x inside a loop: every round has its own x. A function that was made in round 2 always sees the x of round 2, until this event */
  until(c, s, e) {
    const owner = s.loop ? this.owner(c, s) : null;
    if (!owner || owner === c) return e;
    let x = c;
    while (x.outer >= 0 && this.calls[x.outer] !== owner) x = this.calls[x.outer];
    if (x.made === undefined) return e;
    const l = (this.loopsAt.get(owner.id + ':' + s.loop) || []).findLast(q => q.rounds.length && this.steps[q.rounds[0]].event <= x.made);
    if (!l) return e;
    let lo = 0, hi = l.rounds.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.steps[l.rounds[m]].event <= x.made) lo = m + 1; else hi = m; }
    const end = lo < l.rounds.length ? l.rounds[lo] : l.last;
    return end >= 0 ? Math.min(e, this.steps[end].event - 1) : e;
  }

  /** In which call does a variable live? */
  owner(c, s) {
    switch (s.scope) {
      case 'l': return c;
      case 'g': { const m = this.modules.get(s.home === undefined ? s.file : s.home); return m === undefined ? null : this.calls[m]; }
      case 'f': for (let x = c; x; x = this.calls[x.outer]) if (x.site === s.owner) return x; return null;
      default: return null;                                    // a name inside [x for x in …], or in the body of a class
    }
  }
  put(c, name, e, v, site, quiet) {
    let l = c.vars.get(name);
    if (!l) c.vars.set(name, l = []);
    if (quiet && l.length && l[l.length - 2] === v) return;
    l.push(e, v, site);
  }
  seen(c, s, e, v) {                                           // a read shows another value than the one that we know: somebody changed it, or we never saw it
    const x = this.owner(c, s), raw = this.tape.words[v];
    if (!x || raw[0] === 'k' || raw[0] === 'm' || (s.loop && this.until(c, s, e) < e)) return;
    const l = x.vars.get(s.name);
    if (!l) { if (s.scope !== 'g') this.put(x, s.name, e, v, -1); } else if (l[l.length - 2] !== v) this.put(x, s.name, e, v, -1);
  }

  // ---------------------------------------------------------------- after the run: quick ways to find things

  index(t, n) {
    const { steps, calls } = this, last = new Int32Array(calls.length).fill(-1);
    this.next = new Int32Array(steps.length).fill(-1); this.prev = new Int32Array(steps.length).fill(-1);
    steps.forEach((s, i) => { const c = s.call; if (last[c] >= 0) { this.next[last[c]] = i; this.prev[i] = last[c]; } last[c] = i; });
    this.kidsOf = calls.map(() => []); this.roots = [];
    for (const c of calls) if (c.parent >= 0) this.kidsOf[c.parent].push(c.id); else this.roots.push(c.id);
    // all events of one place in the source text, in the order of time
    const count = new Int32Array(this.sites.list.length + 1), use = o => o === OP.v || o === OP.a || o === OP.w || o === OP.c || o === OP.q || o === OP.W || o === OP.t;
    for (let e = 0; e < n; e++) if (use(t.op[e])) count[t.a[e] + 1]++;
    for (let i = 1; i < count.length; i++) count[i] += count[i - 1];
    this.from = count.slice(); this.atSite = new Int32Array(count[count.length - 1]);
    const at = count.slice();
    for (let e = 0; e < n; e++) if (use(t.op[e])) this.atSite[at[t.a[e]]++] = e;
  }
  /** The last event of this place before e, in this call: the value of `x + 1` that was just calculated. */
  /** The first event of this place between two others, in any call. -1: there is none */
  /** The first event at this place after `after` (and with this value, if one is given) */
  firstAt(site, after, before, kinds, value) {
    let lo = this.from[site], hi = this.from[site + 1];
    const end = hi;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.atSite[m] <= after) lo = m + 1; else hi = m; }
    for (let i = lo; i < end && i < lo + 2000 && this.atSite[i] < before; i++) if ((!kinds || kinds.includes(this.tape.op[this.atSite[i]])) && (value === undefined || this.tape.valueAt(this.atSite[i]) === value)) return this.atSite[i];
    return -1;
  }
  lastAt(site, before, call, kinds) {
    if (!site) return -1;
    let lo = this.from[site], hi = this.from[site + 1];
    const first = lo;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.atSite[m] < before) lo = m + 1; else hi = m; }
    for (let i = lo - 1; i >= first && i > lo - 2000; i--) { const e = this.atSite[i]; if ((call < 0 || this.callAt(e) === call) && (!kinds || kinds.includes(this.tape.op[e]))) return e; }
    return -1;
  }
  callAt(e) { const s = this.stepOf[e]; return s < 0 ? -1 : this.steps[s].call; }
  endOf(n) { return n + 1 < this.steps.length ? this.steps[n + 1].event - 1 : this.n - 1; }
  /** What does a variable hold after event e?  { event, val, site } */
  varAt(c, name, e) { const l = c.vars.get(name); if (!l) return null; const i = after(l, e, 3); return i < 0 ? null : { event: l[i * 3], val: l[i * 3 + 1], site: l[i * 3 + 2], i }; }
  fieldAt(x, key, e) { const l = x.fields.get(key); if (!l) return null; const i = after(l, e, 3); return i < 0 ? null : { event: l[i * 3], val: l[i * 3 + 1], cause: l[i * 3 + 2], i }; }
  sizeAt(x, e) { const i = after(x.sizes, e, 3); return i < 0 ? null : { event: x.sizes[i * 3], val: x.sizes[i * 3 + 1], cause: x.sizes[i * 3 + 2] }; }
  raw(val) { return val < 0 ? 'u' : this.tape.words[val]; }
  key(name) { return this.tape.known.get(name); }
  get lang() { return this.language; }
}

module.exports = { Play, after, nameOf };
