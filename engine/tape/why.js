'use strict';
// "This is wrong. Why?" We go back from a wrong text in the output. Where the diary says clearly where the wrong text came from, we go on alone.
// Where a line made something new, we show what it used, and the person says which of these is wrong. If all of them are right, the line itself is wrong: found.
const { OP, STATEMENTS } = require('./read');
const { short, placeFrom, LISTS } = require('./data');
const { notRun } = require('./not-run');
const { Trail, PUTS } = require('./trail');

const ALONE = 200;                                             // so many steps back without a question at most
/** The text of a simple value: { s, size }. Of a long text the diary only has the beginning, but it knows how long it was */
const LETTER = { n: '\n', t: '\t', r: '\r', 0: '\0' };
const plainOf = (d, raw) => {
  if (raw && raw.startsWith('r"\'')) { const x = /^'(\\?)([^]+)'$/.exec(JSON.parse(raw.slice(1))), s = x && (x[1] ? LETTER[x[2]] || x[2] : x[2]); return s && [...s].length === 1 ? { s, size: s.length } : null; }      // one char of Java: 'a'
  if (!raw || !/^[sSifTFnU]/.test(raw)) return null;
  const x = d.parse(raw), s = x.plain !== undefined ? x.plain : x.text;
  return { s, size: x.length || s.length };
};
const CHANGES = new Set([...PUTS, 'pop', 'popleft', 'remove', 'discard', 'clear', 'delete', 'shift', 'poll', 'removeIf', 'removeFirst', 'removeLast', 'addAll', 'removeAll', 'popitem']);
const PASSES = /^(map|filter|zip|enumerate|reversed|iter|islice|chain|chain\.from_iterable)$/;      // these only give things on, one after the other
const SORTS = /^(sort|sorted|toSorted|reverse|reversed|shuffle)$/;
const LEAVES = /^(break|return|raise|throw|continue|yield)$/i;      // lines that leave a loop or a function
const more = x => !!x && x.s.trim().length > 1;

/** All that was printed: { text, at: [begin of every piece], events } */
function printed(view) {
  if (view.printed_) return view.printed_;
  const { p } = view, at = [], events = [];
  let text = '';
  for (const e of p.prints) if (p.tape.op[e] === OP.P) { at.push(text.length); events.push(e); text += JSON.parse(p.tape.valueAt(e)); }
  return view.printed_ = { text, at, events };
}

class Why {
  /** @param {import('./view').TapeView} view */
  constructor(view) { this.v = view; this.p = view.p; this.d = view.d; this.r = new Trail(view.p, view.d, true); this.s = view.p.sites; this.t = view.p.tape; this.known = new Map(); }

  // ---------------------------------------------------------------- where do we begin?

  /** The value that printed this place of the output */
  begin(at, size) {
    const { p, t } = this, out = printed(this.v), k = out.at.findLastIndex(x => x <= at);
    if (k < 0) return null;
    const e = out.events[k], n = p.stepOf[e], text = JSON.parse(t.valueAt(e)), q = at - out.at[k];
    this.piece = { whole: text, at: q, size: Math.min(size, text.length - q) };
    this.after_(k ? out.events[k - 1] : -1, e);
    if (n < 0) return null;
    return { step: n, event: e };
  }
  /** The wrong place is the begin of a piece: then perhaps something is missing before it. from: when the piece before was written, to: when this one was written */
  after_(from, to, empty = []) { this.gap = this.piece && !this.piece.whole.slice(0, this.piece.at).trim() ? { from, to, empty } : null; }
  /** Does this text cover the wrong place of the whole text? If yes, at which place of it? -1: no */
  covers(x, piece = this.piece) {
    if (!piece || !x || !x.s.length) return -1;
    for (let i = piece.whole.indexOf(x.s); i >= 0 && i <= piece.at; i = piece.whole.indexOf(x.s, i + 1)) if (i + x.size >= piece.at + piece.size && i + x.size <= piece.whole.length) return i;
    return -1;
  }
  /** Not "19" in "1956" */
  wholeWord(x) { const i = this.covers(x), { whole } = this.piece || {}, word = c => !!c && /[\p{L}\p{N}_]/u.test(c); return i >= 0 && !(word(whole[i - 1]) && word(whole[i])) && !(word(whole[i + x.size - 1]) && word(whole[i + x.size])); }
  narrow(x) { const i = this.covers(x); if (i < 0) return false; this.piece = { whole: this.piece.whole.slice(i, i + x.size), at: this.piece.at - i, size: this.piece.size }; if (this.piece.whole.slice(0, this.piece.at).trim()) this.gap = null; return true; }

  // ---------------------------------------------------------------- one line and what it used

  /** Everything that a line used for this value: [{ name, raw, site, event, call }] */
  used(stop) {
    const q = stop.site ? this.s.get(stop.site) : null, c = q && (q.kind === 'call' ? q : q.from ? this.s.get(q.from) : null), of = c && c.kind === 'call' && c.method && stop.lib === c.name ? [c.of] : [];
    let parts = [...of.filter(k => !(stop.parts || []).includes(k)), ...(stop.parts || [])];
    // x if test else y: the test is a part of it too.  d.items(): nobody can look into that, so we show d
    parts = parts.flatMap(k => { const s = this.s.get(k); return s && s.kind === 'comp' && s.lists ? s.lists.map(l => l[0]) : [k]; });      // f(x) for x in list: the list is the interesting part

    // words[1:n]: n is a part of it too. And a constant was chosen by "test ? 1 : 2": the test is what decided
    const z = q && q.from ? this.s.get(q.from) : q, ends = z && z.slice ? this.s.list.filter(x => x && x.up === z.id && x.id !== z.of).map(x => x.id) : [], chose = !parts.length && z && z.kind === 'choice' ? this.tests(z.id) : []; for (let s = z, up = z && this.s.get(z.up); up && up.kind === 'choice' && up.test && up.test !== s.id; s = up, up = this.s.get(up.up)) chose.push(up.test);
    const wide = [...ends, ...chose, ...parts.flatMap(k => this.tests(k))], open = q => { const s = this.s.get(q.site), x = this.d.objectOf(q.val); return s && s.kind === 'call' && (s.method || PASSES.test(s.name)) && x && x.kind === 'other' ? this.r.parts({ ...stop, parts: [...(s.method ? [s.of] : []), ...s.args.map(a => a[1])] }) : [q]; }, seen = new Set();
    return [...[...this.signs([...parts, ...wide], stop), ...this.r.parts({ ...stop, parts: [...parts, ...wide] }).flatMap(open).flatMap(open)].filter(q => !seen.has(q.text) && seen.add(q.text)).map(q => ({ name: q.text, raw: q.val, site: q.site, event: q.event, call: q.call })), ...this.calledBack(stop), ...(/^(given|library_called|default|new)$/.test(stop.kind || '') ? [] : this.rounds(stop, stop.parts || []))];
  }
  /** all(f(x) for x in list): what f(x) was, for every x */
  rounds(stop, list) {
    const { p, s, t } = this, q = stop.site ? s.get(stop.site) : null, c = q && stop.event !== undefined ? this.callIn(q, stop) : -1;
    if (c < 0) return [];
    const comps = list.map(k => s.get(k)).filter((x, i, l) => x && x.kind === 'comp' && x.parts && l.indexOf(x) === i), out = [];
    for (const x of comps) {
      const k = x.parts[x.parts.length - 1], one = s.get(k), first = p.steps[this.firstPiece(p.stepOf[c])].event;
      if (!one || one.kind === 'const') continue;
      const names = x.lists.flatMap(l => l[1]), reads = s.list.filter(y => y && y.kind === 'name' && !y.set && names.includes(y.name) && s.inside(y.id, x.id) && !x.lists.some(l => s.inside(y.id, l[0])));
      for (let e = p.lastAt(k, stop.event, stop.call, [OP.v, OP.a]); e >= first && out.length < 200; e = p.lastAt(k, e, stop.call, [OP.v, OP.a])) {
        const before = p.lastAt(k, e, stop.call, [OP.v, OP.a]), with_ = names.map(y => { let best = -1; for (const z of reads) if (z.name === y) best = Math.max(best, p.lastAt(z.id, e, stop.call, [OP.v])); return best > before ? `${y} = ${this.d.text(p.raw(t.val[best]), best, y, 24)}` : ''; }).filter(Boolean);
        out.unshift({ name: `${short(s.text(one), 40)}${with_.length ? `   (${with_.join(', ')})` : ''}`, raw: p.raw(t.val[e]), site: k, event: e, call: stop.call, round: true, from: x.lists.map(l => l[0]), at: stop.step });
      }
    }
    return out;
  }
  /** A line that called something goes on in new steps. The first of them */
  firstPiece(n) { const { p } = this; while (n >= 0 && p.steps[n].how === 'back' && p.prev[n] >= 0) n = p.prev[n]; return Math.max(0, n); }
  /** x in y, a < b, a + b: a function of ours can stand behind the sign (__contains__, __lt__, __add__). Then its answer is a value of this line */
  signs(list, stop, deep = 0) {
    return list.flatMap(k => {
      const s = this.s.get(k);
      if (!s || deep > 6 || !['compare', 'math', 'not', 'and', 'or'].includes(s.kind)) return [];
      const e = this.p.lastAt(k, stop.event + 1, stop.call, [OP.v]), mine = e >= 0 && this.r.hidden(e, stop.call) >= 0;
      return [...(mine ? [{ text: this.s.text(s), val: this.p.raw(this.t.val[e]), site: k, event: e, call: stop.call }] : []), ...this.signs(s.parts || [], stop, deep + 1)];
    });
  }
  /** [x for x in list if test]: the tests. key: they said yes, so this thing is in the list. No key: every time that they said no */
  compTests(o, key) {
    const { p, r, s, t, d } = this, x = p.objects.get(o), b = x && r.bornIn(x), q = b && b.site;
    if (!q || q.kind !== 'comp' || !(q.lists || []).some(l => l[2] && l[2].length)) return [];
    const tests = q.lists.flatMap(l => l[2] || []), yes = e => !/^(F|n|i0|f0\.0|f-0\.0|s"")$/.test(p.raw(t.val[e])) && !(d.objectOf(p.raw(t.val[e])) && d.size(d.objectOf(p.raw(t.val[e])), e) === 0), check = (k, e) => ({ site: s.get(k), test: k, event: e, step: p.stepOf[e], comp: true, yes: yes(e) });
    if (key !== undefined) {
      const f = p.fieldAt(x, key, b.event), from = f && r.partOfComp(x, t.words[key], p.raw(f.val), b, q);
      return from ? tests.map(k => [k, p.lastAt(k, from.event + 1, b.call, [OP.v])]).filter(y => y[1] >= 0).map(y => check(...y)) : [];
    }
    const out = [], first = p.steps[this.firstPiece(p.stepOf[b.event])].event;      // the tests can call functions: then the line has many pieces
    for (const k of tests) for (let e = p.lastAt(k, b.event, b.call, [OP.v]); e >= first && out.length < 40; e = p.lastAt(k, e, b.call, [OP.v])) if (!yes(e)) out.push(check(k, e));
    return out.sort((a, b) => a.event - b.event);
  }
  /** The tests of all "a if test else b" and "test ? a : b" inside of an expression */
  tests(k, deep = 0) { const s = this.s.get(k); return !s || deep > 6 ? [] : [...(s.kind === 'choice' && s.test ? [s.test] : []), ...(s.parts || []).flatMap(q => this.tests(q, deep + 1))]; }
  /** list.filter(f): what f gave back every time */
  calledBack(stop) {
    const { p, s, v } = this, q = stop.site ? s.get(stop.site) : null, c = q && stop.event !== undefined ? this.callIn(q, stop) : -1, kids = c >= 0 ? (p.vias.get(c) || []).map(id => p.calls[id]).filter(y => y.back && y.back.site && !(stop.kind === 'given' && y.back.event > stop.event)) : [];
    return kids.slice(0, 200).map(y => ({ name: `${y.fn === 'lambda' ? 'the small function' : y.fn}(${[...y.args.filter(a => a.name === this.d.lang.self).map(a => ({ text: this.d.text(p.raw(a.val), y.back.event, '', 50) })), ...v.story.argsOf(y)].slice(0, 2).map(a => a.text).join(', ')})`, raw: p.raw(y.back.val), site: y.back.site, event: y.back.event, call: y.id, kid: y.id }));
  }
  callIn(q, stop) { const s = q.kind === 'call' ? q : q.from ? this.s.get(q.from) : null; return s && s.kind === 'call' ? this.p.lastAt(s.id, stop.event + 1, stop.call, [OP.c]) : -1; }
  /** All values that were read by a line. A line that called something goes on in a new step: we need all pieces of it */
  inStep(n) {
    const { p, t, s } = this, out = [], pieces = [n], put = q => q.set || (q.kind === 'call' && ['line', 'expr'].includes((s.get(q.up) || {}).kind));
    for (let q = n; p.steps[q].how === 'back' && p.prev[q] >= 0 && pieces.length < 200;) pieces.unshift(q = p.prev[q]);
    for (const k of pieces) for (let e = p.steps[k].event, end = p.endOf(k); e <= end; e++) if (p.stepOf[e] === k && (t.op[e] === OP.v || t.op[e] === OP.a)) {
      const q = s.get(t.a[e]), raw = p.raw(t.val[e]);
      if (q && ['name', 'attr', 'item', 'call', 'math', 'choice', 'format', 'text', 'compare', 'not', 'and', 'or', 'await', 'comp'].includes(q.kind) && raw[0] !== 'k' && raw[0] !== 'm' && !(raw === 'U' || raw === 'n' ? put(q) : false)) out.push({ name: s.text(q), raw, site: q.id, event: e, call: p.steps[n].call });
    }
    return out;
  }
  /** Is this place inside of [f(x) for x in list]? */
  inComp(k) { for (let q = this.s.get(k); q && !STATEMENTS.has(q.kind); q = this.s.get(q.up)) if (q.kind === 'comp' && q.id !== k) return true; return false; }
  /** The biggest parts of a line: what it used, without the small parts of these */
  tops(n) { const all = this.inStep(n).filter(u => this.s.get(u.site).kind !== 'const'); return all.filter((u, i) => !all.some(w => w !== u && this.s.inside(u.site, w.site)) && !all.some((w, k) => k > i && w.name === u.name)); }
  /** The checks that let this line run, the nearest first */
  around(n) {
    const { p, s } = this, st = p.steps[n], out = [];
    for (let q = s.get(st.site), k = 0; q && q.kind !== 'function' && k < 40; q = s.get(q.up), k++) if ((q.kind === 'if' || q.kind === 'while') && q.test && q.id !== st.site) { const e = p.lastAt(q.id, st.event + 1, st.call, [OP.t]); if (e >= 0) out.push({ site: q, event: e, step: p.stepOf[e] }); }
    return out;
  }
  /** Checks that said no, so another line did not set this value: [{ site, event, step, line, text }]. call: only in this call, null: in every call */
  skipped(places, after, before, call) {
    const { p, s, t } = this, out = [];
    for (const w of places) {
      let best = null;
      for (let q = s.get(w.up), under = w; q && q.kind !== 'function'; under = q, q = s.get(q.up)) {
        let e = -1, loop = false;
        if (q.kind === 'for') { const { id } = q, l = p.loops.find(x => x.site === id && !x.rounds.length && x.last >= 0 && p.endOf(x.last) > after && p.steps[x.last].event < before && (call === null || x.call === call)); if (l) { e = p.endOf(l.last); loop = true; } }
        else if (q.kind === 'if' && q.test && under.kind === 'branch') { const no = under.name === 'yes' ? '0' : '1'; e = call === null ? p.firstAt(q.id, after, before, [OP.t], no) : p.lastAt(q.id, before, call, [OP.t]); if (e >= 0 && t.valueAt(e) !== no) e = -1; }
        if (e > after) { best = { site: q, event: e, step: p.stepOf[e], line: w.line, text: s.line(w), loop }; break; }      // the check next to this line: all checks around it said yes
      }
      if (best && !out.some(x => x.event === best.event)) out.push(best);
    }
    return out.sort((a, b) => (call === null ? a.event - b.event : b.event - a.event)).slice(0, 4);      // for an object: the first check after it was made is the nearest
  }
  /** Lines before this one that could have left the loop or the function, but their check said no */
  exits(n) {
    const { p, s, t } = this, st = p.steps[n], c = p.calls[st.call], here = new Set(), out = [], loop = this.v.story.loopsAt(n)[0], begin = loop ? p.steps[loop.rounds[0]].event : c.at;
    for (let q = s.get(st.site); q; q = s.get(q.up)) here.add(q.id);
    for (const w of s.list) {
      if (!w || w.kind !== 'line' || !LEAVES.test(w.name) || (s.functionOf(w.id) || {}).id !== c.site) continue;
      for (let q = s.get(w.up), under = w; q && q.kind !== 'function' && !(q.kind === 'for' || q.kind === 'while'); under = q, q = s.get(q.up)) if (q.kind === 'if' && q.test && under.kind === 'branch' && !here.has(under.id)) {
        const no = under.name === 'yes' ? '0' : '1', inLoop = loop && s.inside(q.id, loop.site);
        for (let e = p.lastAt(q.id, st.event + 1, st.call, [OP.t]), k = 0; e > (inLoop ? begin : c.at) && k < 60; e = p.lastAt(q.id, e, st.call, [OP.t]), k++) if (t.valueAt(e) === no && !out.some(x => x.event === e)) out.push({ site: q, event: e, step: p.stepOf[e], line: w.line, text: s.line(w) });
        break;
      }
    }
    return out.sort((a, b) => b.event - a.event).slice(0, 60);
  }
  /** All places that put something into a list with this name: tokens.append(x), self.tokens.insert(0, x) */
  putters(name, all = PUTS) { return this.s.list.filter(q => q && q.kind === 'call' && q.method && all.has(q.name) && (this.s.get(q.of) || {}).name === name).slice(0, 30); }
  setters(kind, name) {
    if (!this.sets) { this.sets = new Map(); for (const q of this.s.list) if (q && q.set && (q.kind === 'name' || q.kind === 'attr')) { const k = q.kind + ' ' + q.name, l = this.sets.get(k); if (l) l.push(q); else this.sets.set(k, [q]); } }
    return this.sets.get(kind + ' ' + name) || [];
  }

  // ---------------------------------------------------------------- going back

  /** now: { site, e, call } or { object, key, e }. Goes back alone as long as it is clear. Gives the next question. */
  go(now, pointed = false) {      // pointed: the person said that exactly this value is wrong. If this line cut it out of a longer text, the cut can be the mistake
    const { p, r, d, s } = this, way = [];
    let field = null;
    const tests = now.object !== undefined ? this.compTests(now.object, now.key) : [];
    for (let k = 0; k < ALONE; k++) {
      field = this.fieldAt(now) || field; r.lastField = null;
      const raw = now.object !== undefined ? this.fieldRaw(now) : now.name !== undefined ? this.varRaw(now) : r.valueOf(now.site, now.e, now.call), x = raw && d.objectOf(raw);
      const stops = now.object !== undefined ? r.follow({ object: now.object, key: now.key, e: now.e }) : now.name !== undefined ? r.follow({ call: now.call, name: now.name, e: now.e }) : r.ofSite(now.site, now.e, now.call), last = stops[stops.length - 1], until = now.e;
      if (last && r.lastField && p.stepOf[r.lastField.since] === p.stepOf[last.event]) field = r.lastField;      // return this.comment, in a small function: the value came out of a field too
      // discount(100) gave back 100: a function gave back what it got, and a check there said no to another return line. That is worth a question
      const same = this.unchanged(stops);
      if (same) { way.push(...stops.slice(0, stops.indexOf(same)).filter(q => q.step >= 0)); return { stop: { ...same, until }, used: [{ name: short(this.s.text(s.get(same.site)), 80), raw: same.val, site: same.site, event: same.event, call: same.call }], way, raw: same.val, field }; }
      way.push(...stops.filter(q => q.step >= 0));
      // the wrong text is inside of one thing of this list
      if (this.piece && x && x.kind !== 'other') { const inner = this.inner(x, now.e); if (inner) { const by = this.sortedBy(x, now.e); if (by && !this.been.has('p' + x.id)) { this.been.add('p' + x.id); return this.askPlace(by, { name: this.r.nameOf(x, inner.key), raw: this.fieldRaw(inner), event: now.e, now: inner }, until, way); } this.gap = this.gapOf(x, inner.key, now.e) || this.gap; now = inner; continue; } }
      if (!last && now.site && (s.get(now.site) || {}).kind === 'choice') { const stop = { kind: 'made', site: now.site, event: now.e - 1, step: p.stepOf[now.e - 1], call: now.call, name: '', until, parts: [] }; if (stop.step >= 0) return { stop, used: this.used(stop), way, raw, field, tests }; }      // "a" if test else "b": the test chose it
      if (!last) return { lost: true, way };
      const stop = { ...last, until };
      // the wrong text is inside of one of the values that the line used
      const used = this.used(stop), text = plainOf(d, raw || '');
      const piece = this.piece && this.appended(used, stop, raw);
      if (piece) { way.push(...piece.way); now = piece.now; continue; }
      const before = this.piece && !this.piece.whole.slice(0, this.piece.at).trim() ? this.gap : null;
      if (this.piece) this.narrow(text);
      if (this.piece && raw && /^[ifTF]/.test(raw)) this.piece = null;      // a number is calculated: that its digits stand in another number says nothing
      const inside = this.piece && (x || /^[sS]/.test(raw || 's')) ? used.filter(u => { const s = plainOf(d, u.raw), y = d.objectOf(u.raw); return s ? more(s) && this.covers(s) >= 0 : y && this.inner(y, u.event, true); }).filter((u, i, l) => !u.round || !l.some(w => !w.round)) : [], found = inside.length === 1 ? inside[0] : inside.length ? this.inRow(used) : null, one = found && !this.atEdge(found, used) ? found : null, key = one && `${one.site} ${one.event}`;
      if (one && one.round) {                                  // a sorted list went through [f(x) for x in list]: perhaps only the order is wrong
        const by = one.from.map(l => { const y = this.s.get(l), v = r.valueOf(l, one.event, one.call), o = v && d.objectOf(v); return y && y.kind === 'call' && SORTS.test(y.name) && o ? { site: l, event: p.lastAt(l, one.event, one.call, [OP.v]), step: one.at, call: one.call, lib: y.name } : o && this.sortedBy(o, one.event); }).find(Boolean);
        if (by && !this.been.has('p' + by.event)) { this.been.add('p' + by.event); this.narrow(plainOf(d, one.raw)); return this.askPlace(by, { ...one, now: { site: one.site, e: one.event + 1, call: one.call } }, until, way); }
      }
      if (one && !this.been.has(key) && !(one.round && this.covers(plainOf(d, one.raw)) === this.piece.at)) { this.been.add(key); now = { site: one.site, e: one.event + 1, call: one.call }; this.gap = this.gapIn(used, stop) || before; continue; }
      if (x && !['other', 'class', 'error'].includes(x.kind) && d.fields(x, until, 1).length) { const q = s.get(now.site), of = q && ['name', 'attr'].includes(q.kind) ? q.name : last.name; if (x.kind !== 'object' && of) field = { name: of, puts: true, all: CHANGES, since: x.born, until }; return { list: x, event: until, stop, used: this.used(stop).filter(u => u.raw !== raw && !u.round && !this.inComp(u.site)), way, raw, field }; }
      if (stop.lost || stop.step < 0) return { lost: true, way, stop };
      const host = inside.length || (k === 0 && pointed && stop.site === now.site) ? null : this.host(text, used, stop.event);
      if (host) { const id = `${host.site || host.object} ${host.key || ''} ${host.e}`; if (!this.been.has(id)) { this.been.add(id); now = host; continue; } }
      if (this.piece && !inside.length) { const q = this.s.get(stop.site), c = q ? this.callIn(q, stop) : -1, seen = c >= 0 ? this.seenBefore(c, stop.event, way, used) : null; if (seen) return seen; }
      this.gap = this.gapIn(used, stop) || this.gap;
      return { stop, used, way, raw, field, tests };
    }
    return { lost: true, way };
  }
  /** The "return x" of a function that got x from outside and did not change it, if there are other return lines whose check said no */
  unchanged(stops) {
    const { p, s } = this;
    for (const [i, q] of stops.entries()) {
      const c = q.name === 'return' && q.site && q.step >= 0 ? p.calls[q.call] : null;
      if (!c || this.been.has('r' + q.step) || !stops.slice(i + 1).some(y => /^(given|library_called)$/.test(y.kind) && y.call === c.parent && y.fn === c.fn)) continue;
      this.been.add('r' + q.step);
      if (this.skipped(s.list.filter(w => w && w.kind === 'line' && w.name === 'return' && s.functionOf(w.id).id === c.site && !s.inside(q.site, w.id)), c.at, p.endOf(q.step) + 1, c.id).length) return q;
    }
    return null;
  }
  /** A sorted list: is this thing wrong, or only its place? The comparisons decided the place */
  askPlace(by, thing, until, way) { const stop = { ...by, kind: 'placed', until }; return { stop, used: [{ ...thing, piece: this.piece }, ...this.calledBack(stop)], way, raw: null, placed: true }; }
  /** Java: text.append(a); text.append(b). Which append() wrote the wrong place? We count the letters */
  appended(used, stop, raw) {
    const { p, t, d, s } = this, u = used.find(x => { const y = d.objectOf(x.raw); return y && /^StringBu(ilder|ffer)$/.test(y.type); }), y = u && d.objectOf(u.raw);
    if (!y || !raw || !/^[sS]/.test(raw) || this.been.has(`sb${y.id} ${stop.event}`)) return null;
    this.been.add(`sb${y.id} ${stop.event}`);
    const me = 'o' + y.id, { at, size, whole } = this.piece;
    const end = stop.kind === 'inside' ? stop.until : stop.event;      // the last append() is still open at the moment when it changes the text
    let length = 0, best = null, full = -1, empty = [];           // full: the last piece before with text in it. empty: pieces without text since then
    for (let e = y.born; e < end; e++) {
      if (t.op[e] !== OP.c || t.valueAt(e) !== me) continue;
      const q = s.get(t.a[e]);
      if (!q.method || /^(toString|length|charAt|isEmpty|indexOf|lastIndexOf|substring|capacity|chars)$/.test(q.name)) continue;
      if (q.name === 'setLength' && q.args[0] && (s.get(q.args[0][1]) || {}).value === 'i0') { length = 0; best = null; continue; }
      if (q.name !== 'append' || q.args.length !== 1) return null;                 // insert, delete, reverse: then we cannot count
      const call = p.callAt(e), after = p.firstAt(q.id, e, end, [OP.v]), x = plainOf(d, this.r.valueOf(q.args[0][1], after < 0 ? end : after, call) || '');
      if (!x) return null;
      if (length <= at && at + size <= length + x.size) best = { e: after < 0 ? end : after, call, site: q.args[0][1], x, from: length, line: q, gap: [full < 0 ? y.born : full, e, empty] };
      if (x.size) { full = e; empty = []; } else { const z = p.lastAt(q.args[0][1], (after < 0 ? end : after) + 1, call, [OP.v, OP.a]); if (z >= 0) empty.push({ name: s.text(s.get(q.args[0][1])), raw: p.raw(t.val[z]), site: q.args[0][1], event: z, call }); }
      length += x.size;
    }
    const all = plainOf(d, raw);
    if (!best || length !== all.size || !whole.startsWith(best.x.s, best.from)) return null;
    this.piece = { whole: whole.slice(best.from, best.from + best.x.size), at: at - best.from, size };
    this.after_(...best.gap);
    const n = p.stepOf[best.e];
    return { now: { site: best.site, e: best.e, call: best.call }, way: [{ step: n, event: best.e, file: p.steps[n].file, line: best.line.line, val: this.r.valueOf(best.site, best.e, best.call), name: '' }] };
  }
  /** Did somebody sort this list, or the list that it was made from? Then the wrong thing can also be right, and only its place wrong */
  sortedBy(x, e, deep = 0) {
    const { p, t, s, r, d } = this;
    if (!LISTS.has(x.kind) || deep > 4) return null;
    for (const l of x.fields.values()) { const w = p.fieldAt(x, t.key[l[0]] === undefined ? 0 : t.key[l[0]], e) || null, c = w && w.cause >= 0 && t.op[w.cause] === OP.c ? s.get(t.a[w.cause]) : null; if (c && SORTS.test(c.name)) return { site: c.id, event: w.cause, step: p.stepOf[w.cause], call: p.callAt(w.cause), lib: c.name }; break; }
    const b = r.bornIn(x), q = b && b.site;
    if (!q) return null;
    if (q.kind === 'call' && SORTS.test(q.name)) return { site: q.id, event: b.event, step: p.stepOf[b.event], call: b.call, lib: q.name };
    const from = q.kind === 'comp' ? q.lists && q.lists[0] && q.lists[0][0] : q.kind === 'call' && /^(map|list|tuple|slice|from|toList|copy|concat)$/.test(q.name) ? (q.method ? q.of : q.args[0] && q.args[0][1]) : 0, y = from ? d.objectOf(r.valueOf(from, b.event + 1, b.call) || 'u') : null;
    return y && y !== x ? this.sortedBy(y, b.event, deep + 1) : null;
  }
  /** The last loop around this line (or around the call of its function) that ended before the value was used: with one more round the value would be another one */
  loopEnd(stop) {
    const { p, s, t } = this;
    for (let n = stop.step, k = 0; n >= 0 && k < 12; n = this.callerOf(p.calls[p.steps[n].call]), k++) {
      const call = p.steps[n].call;
      for (const l of this.v.story.loopsAt(n)) {
        let q = l.rounds[l.rounds.length - 1], last = q;
        for (; q >= 0 && s.inside(p.steps[q].site, l.site); q = p.next[q]) last = q;
        const out = q >= 0 ? p.steps[q].event : p.calls[call].end >= 0 ? p.calls[call].end : p.n;
        if (out > stop.until || out < stop.event) continue;
        const site = s.get(l.site), z = s.get(p.steps[last].site);
        if (z && LEAVES.test(z.name)) { const c = this.around(last).find(c => s.inside(c.site.id, l.site)); if (c) return { ...c, line: l.line, text: s.line(site), ends: true }; }
        const e = site.kind === 'while' ? p.lastAt(site.id, out + 1, call, [OP.t]) : -1;
        if (e >= 0 && t.valueAt(e) === '0') return { site, event: e, step: p.stepOf[e], line: l.line, text: s.line(site), ends: true };
        return null;                                           // for x in list: the list had no more things
      }
    }
    return null;
  }
  /** Which variable is it? The same name in another function is another variable */
  home(q) { return q.scope === 'f' ? q.owner : q.scope === 'g' ? 'g' + (q.home === undefined ? q.file : q.home) : (this.s.functionOf(q.id) || {}).id; }
  /** The value stands in a field of an object. Since when, and until when could somebody have changed it? */
  fieldAt(now) {
    const { p, t } = this, s = now.site ? this.s.get(now.site) : null, at = s && s.kind === 'attr' ? p.lastAt(now.site, now.e, now.call, [OP.a]) : -1, o = now.object !== undefined ? now.object : at >= 0 ? t.on[at] : -1, key = now.object !== undefined ? now.key : at >= 0 ? t.key[at] : -1, x = o > 0 ? p.objects.get(o) : null, w = x && x.kind === 'object' ? p.fieldAt(x, key, now.e) : null;
    if (w) return { name: t.words[key], since: w.event, until: at >= 0 ? at : now.e };
    // a thing in a list: who else puts things into this list?
    const it = s && s.kind === 'item' ? p.lastAt(now.site, now.e, now.call, [OP.a]) : -1, list = now.object !== undefined ? o : it >= 0 ? t.on[it] : -1, y = list > 0 ? p.objects.get(list) : null, z = y && LISTS.has(y.kind) ? p.fieldAt(y, now.object !== undefined ? now.key : t.key[it], now.e) : null, of = s && s.of ? this.s.get(s.of) : null;
    if (!z || !of || !['attr', 'name'].includes(of.kind)) return null;
    return { name: of.name, puts: true, since: Math.min(z.event, y.born), until: it >= 0 ? it : now.e };
  }
  /** The other way round: this text was cut out of a longer one. Exactly one of the used values holds it */
  host(text, used, e) {
    const { d, p } = this;
    if (!more(text) || text.size !== text.s.length || !/[\p{L}\p{N}]/u.test(text.s)) return null;
    const holds = raw => { const x = raw[0] === 's' || raw[0] === 'S' ? plainOf(d, raw) : null; return x && x.s.includes(text.s) ? x : null; }, set = x => { this.piece = x.size === x.s.length && x.s.indexOf(text.s) === x.s.lastIndexOf(text.s) ? { whole: x.s, at: x.s.indexOf(text.s), size: text.s.length } : null; };
    const all = used.filter(u => holds(u.raw));
    if (all.length > 1 || used.some(u => !holds(u.raw) && /^[sSifTFnU]/.test(u.raw))) return null;      // result = result + "": perhaps the empty text is the wrong one
    if (all.length) { set(holds(all[0].raw)); return { site: all[0].site, e: all[0].event + 1, call: all[0].call }; }
    const inLists = used.flatMap(u => { const x = d.objectOf(u.raw); return x && (LISTS.has(x.kind) || x.kind === 'dict') ? d.fields(x, e, 500).filter(f => holds(p.raw(f.val))).map(f => ({ object: x.id, key: f.key, e: u.event, raw: p.raw(f.val) })) : []; });
    if (inLists.length !== 1) return null;
    set(holds(inLists[0].raw));
    return { object: inLists[0].object, key: inLists[0].key, e: inLists[0].e };
  }
  /** The first wrong letter is the first letter of this part. Then perhaps something is missing before it, and another part was empty */
  atEdge(one, used) { return this.piece.size === 1 && this.covers(plainOf(this.d, one.raw)) === this.piece.at && used.some(u => u !== one && /^(s""|n|U)$/.test(u.raw)); }
  /** a + b + c: the lengths say which of them covers the place */
  inRow(used) {
    const all = used.map(u => plainOf(this.d, u.raw)), { whole, at, size } = this.piece;
    if (!all.every(Boolean) || all.reduce((n, x) => n + x.size, 0) !== whole.length) return null;
    let from = 0, found = null;
    for (const [i, x] of all.entries()) { if (!whole.startsWith(x.s, from)) return null; if (from <= at && at + size <= from + x.size) found = used[i]; from += x.size; }
    return found;
  }
  varRaw({ call, name, e }) { const w = this.p.varAt(this.p.calls[call], name, e); return w && w.val >= 0 ? this.p.raw(w.val) : null; }
  fieldRaw({ object, key, e }) { const x = this.p.objects.get(object), f = x && this.p.fieldAt(x, key, e); return f && f.val >= 0 ? this.p.raw(f.val) : null; }
  /** The one thing in this list that holds the wrong text. only: just say if there is one */
  inner(x, e, only = false, deep = 0) {
    const { d, p } = this, fits = [];
    for (const f of d.fields(x, e, LISTS.has(x.kind) ? 2000 : 80)) {
      const raw = p.raw(f.val), s = plainOf(d, raw), y = !s && deep < 2 ? d.objectOf(raw) : null;
      if (s ? more(s) && this.covers(s) >= 0 : y && y.kind !== 'other' && this.inner(y, e, true, deep + 1)) fits.push(f);
      if (fits.length > 1 && !LISTS.has(x.kind)) return null;
    }
    // the same text can be two times in a list. If the whole text was put together from the list, the place tells us which one it is
    let f = fits.length === 1 ? fits[0] : null;
    if (!f && fits.length > 1) {
      const all = d.fields(x, e, 2000).map(q => plainOf(d, p.raw(q.val)));
      const long = all.every(Boolean) ? all.reduce((n, s) => n + s.size, 0) : -1;
      if (long >= 0) for (const gap of ['', '\n', ' ', ', ', ',']) {
        if (this.piece.whole.length !== long + gap.length * (all.length - 1)) continue;
        let at = 0, i = -1;
        const fit = all.every((s, k) => { const ok = this.piece.whole.startsWith(s.s, at); if (at <= this.piece.at && this.piece.at < at + s.size + gap.length) i = k; at += s.size + gap.length; return ok; });
        if (fit && i >= 0) { f = d.fields(x, e, 2000)[i]; break; }
      }
    }
    if (!f) return null;
    return only ? true : { object: x.id, key: f.key, e };
  }
  /** The text was made by code that is not ours (a library, a template). But during this call one of our functions gave back a part of it: there we go on */
  seenBefore(after, before, way, used = []) {
    const { p, t, d } = this;
    if (!this.piece) return null;
    let best = null;
    const fits = new Map(), good = v => { if (!fits.has(v)) { const s = plainOf(d, p.raw(v)); fits.set(v, more(s) && this.wholeWord(s) ? s.size : 0); } return fits.get(v); };
    for (let e = before - 1; e > after && !best; e--) if (t.op[e] === OP.q && t.val[e] >= 0 && p.stepOf[e] >= 0 && !this.been.has('b' + e) && good(t.val[e])) best = { e };
    if (!best) return null;
    const { e } = best, q = this.s.get(t.a[e]), now = { site: q.id, e: e + 1, call: p.callAt(e) };
    this.been.add('b' + e);
    const order = used.map(u => { const s = this.s.get(u.site), y = d.objectOf(u.raw); return y && s && s.kind === 'call' && SORTS.test(s.name) ? { site: s.id, event: u.event, step: p.stepOf[u.event], call: u.call, lib: s.name } : y && this.sortedBy(y, u.event); }).find(Boolean);
    this.narrow(plainOf(d, p.raw(t.val[e])));
    if (order) return this.askPlace(order, { name: short(this.piece.whole.trim(), 40), raw: p.raw(t.val[e]), event: e, now }, before, way);
    const next = this.go(now);
    next.way = [...way, { step: p.stepOf[e], same: true, file: p.steps[p.stepOf[e]].file, line: q.line, val: p.raw(t.val[e]) }, ...next.way];
    return next;
  }

  // ---------------------------------------------------------------- the questions

  /** @param {string[]} answers  u2 = used value 2 is wrong, e5 = thing 5 of the list, c0 = this check, s0 = the check that said no, way = this line should not run, w84 = the line of step 84 on the way should not run, line = all of it is right: the line is wrong */
  ask({ answers = [], ...from }) {
    const id = JSON.stringify(from), key = k => id + '|' + answers.slice(0, k).join(' ');
    let k = answers.length;
    while (k > 0 && !this.known.has(key(k))) k--;
    let state = this.known.get(key(k));
    if (!state) { this.been = new Set(); this.piece = this.gap = null; state = { q: this.first(from), piece: this.piece, gap: this.gap, been: new Set(this.been) }; k = 0; this.known.set(key(0), state); }
    for (; k < answers.length && !state.q.found && !state.q.lost && !state.q.noCheck; k++) { this.piece = state.piece; this.gap = state.gap; this.been = new Set(state.been); state = { q: this.after(state.q, answers[k]), piece: this.piece, gap: this.gap, been: this.been }; this.known.set(key(k + 1), state); }
    this.state = state;
    const { go, ...q } = state.q;
    void go;
    return { ...q, asked: answers.length };
  }
  first({ at = -1, size = 1, step = -1, addr, n = -1, file, line }) {
    if (file) return { ...notRun(this, { file, line, n }), cut: this.p.rec.lost > 0 };
    if (addr !== undefined) { const x = placeFrom(addr), e = this.p.endOf(n), g = this.go('object' in x ? { object: x.object, key: x.word, e } : { call: x.call, name: this.t.words[x.word], e }); return this.show(g); }
    if (at >= printed(this.v).text.length) { const l = printed(this.v).events; this.gap = { from: l.length ? l[l.length - 1] : -1, to: this.p.n, empty: [] }; return this.showGap(); }
    const b = at >= 0 ? this.begin(at, size) : step >= 0 ? { step, event: this.p.endOf(step) } : null;
    if (!b) return { lost: true, way: [] };
    const all = this.inStep(b.step), fit = all.filter(u => { const s = plainOf(this.d, u.raw), y = this.d.objectOf(u.raw); return s ? more(s) && this.covers(s) >= 0 : y && this.inner(y, u.event, true); }).filter((u, i, l) => !this.inComp(u.site) || !l.some(w => w !== u && this.s.inside(u.site, w.site))).sort((x, y) => (plainOf(this.d, x.raw) || { size: 1e9 }).size - (plainOf(this.d, y.raw) || { size: 1e9 }).size)[0];
    if (fit) { const g = this.go({ site: fit.site, e: fit.event + 1, call: fit.call }); if (!g.lost) return this.show(g); }
    const first = this.firstPiece(b.step);
    const seen = at >= 0 ? this.seenBefore(this.p.steps[first].event, b.event, []) : null;
    if (seen && !seen.lost) return this.show(seen);
    // where the program stopped. Of a check, the values in it are more interesting than its answer
    const { card } = this.v, own = this.tops(b.step), used = own.flatMap(u => (['compare', 'not', 'and', 'or'].includes(this.s.get(u.site).kind) ? this.r.parts({ parts: [u.site], event: b.event, call: u.call }).map(x => ({ name: x.text, raw: x.val, site: x.site, event: x.event, call: x.call })) : [u]));
    const stopped = at < 0 && card.stopped && card.stopped.step === b.step, check = stopped && card.why && /\bthe check .* was not true/.test(card.why);
    if (check && used.length === 1) { const g = this.go({ site: used[0].site, e: used[0].event + 1, call: used[0].call }); if (!g.lost) return { ...this.show(g), begin: { check: short(card.why.replace(/^.*?\bthe check (.*?) was not true.*$/s, '$1'), 90), name: used[0].name, value: this.d.text(used[0].raw, used[0].event, used[0].name, 60) } }; }
    return { ...this.show({ stop: { step: b.step, event: b.event, call: this.p.steps[b.step].call }, used, way: [], raw: null }), stopped: stopped ? card.why : '' };
  }
  after(q, answer) {
    const [, kind, n] = /^([a-z]+?)(\d*)$/.exec(answer) || [], i = Number(n), { gap } = this;
    this.gap = null;
    if (kind === 'miss' && gap) { this.gap = gap; return this.showGap(); }
    if (kind === 'none') return { found: true, between: true, ...this.place(q.step), was: { used: [] }, next: q.next };
    if (kind === 'line') return { found: true, step: q.step, file: q.file, line: q.line, to: q.to, text: q.text, fn: q.fn, call: q.call, was: { value: q.value, used: q.used, check: q.check } };
    if (kind === 'u' && q.go.used[i] && q.go.used[i].now) { this.piece = q.go.used[i].piece; return this.show(this.go(q.go.used[i].now)); }
    if (kind === 'u' && q.go.used[i]) { const u = q.go.used[i], s = plainOf(this.d, u.raw); if (this.piece && !this.narrow(s)) this.piece = null; return this.show(this.go({ site: u.site, e: u.event + 1, call: u.call }, true)); }
    if (kind === 'e' && q.go.things[i]) { const f = q.go.things[i]; this.piece = null; return this.show(this.go({ object: q.go.list.id, key: f.key, e: q.go.event })); }
    if (kind === 'g' && q.go.places && q.go.places[i]) return notRun(this, { ...q.go.places[i], n: -1 });
    if (kind === 'c' && q.go.checks[i]) return this.showCheck(q.go.checks[i]);
    if (kind === 's' && q.go.skipped[i]) return this.showCheck(q.go.skipped[i]);
    if (kind === 'w' && n) { this.piece = null; return this.showWay(i); }
    if (kind === 'way') { this.piece = null; return this.showWay(q.step); }
    if (kind === 'call') { const up = this.callerOf(this.p.calls[this.p.steps[q.step].call]); return up >= 0 ? this.showWay(up, q.step) : { lost: true, way: [] }; }
    throw new Error('unknown answer');
  }
  /** This line should not run now. Why did it? A check said yes, or a line before did not leave, or the function should not be called.
   * from: we come from a function that this line called. Then the values of the line count too: they decide what is called */
  showWay(n, from = -1, all = false) {
    const checks = this.around(n).slice(0, 4), skipped = this.exits(n).filter(x => !checks.some(c => c.event === x.event)), call = this.p.calls[this.p.steps[n].call], up = this.callerOf(call);
    if (from < 0 && !all && !checks.length && !skipped.length) return up >= 0 ? this.showWay(up, n) : this.p.calls[this.p.steps[n].call].module ? { noCheck: true, ...this.place(n) } : { lost: true, way: [] };
    if (from < 0 && !all && checks.length + skipped.length === 1 && (up < 0 || call.module)) return this.showCheck(checks[0] || skipped[0]);
    const round = c => { const l = this.v.story.loopsAt(c.step)[0]; return l && !l.late ? this.v.story.roundOf(l, c.step) + 1 : 0; }, used = from < 0 ? [] : this.tops(n).slice(0, 12);
    return { ...this.place(n), here: true, calls: from < 0 ? '' : this.p.calls[this.p.steps[from].call].fn, used: used.map(u => this.words(u)), things: [], checks: checks.map(c => this.checkWords(c)), skipped: skipped.map(c => ({ ...this.checkWords(c), round: round(c) })), caller: up >= 0 && !call.module ? { ...this.place(up), fn: call.fn } : null, way: [], go: { used, checks, skipped, things: [] } };
  }
  /** Something is missing in the output. After the piece before it and before this piece, the program asked these checks: one of them can be wrong. Or a text was empty */
  showGap() {
    const { p, s, t } = this, { from, to, empty } = this.gap, last = new Map(), step = from >= 0 ? p.stepOf[from] : 0;
    for (let e = from + 1; e < to; e++) if (t.op[e] === OP.t && p.stepOf[e] >= 0) { const q = s.get(t.a[e]); if (q && (q.kind === 'if' || q.kind === 'while') && q.test) { const x = last.get(q.id + t.valueAt(e)); last.delete(q.id + t.valueAt(e)); last.set(q.id + t.valueAt(e), { site: q, event: e, step: p.stepOf[e], times: x ? x.times + 1 : 1 }); } }
    for (const l of p.loops) { const q = s.get(l.site), e = q && q.kind === 'for' && q.value && l.last >= 0 ? p.endOf(l.last) : -1; if (e > from && e < to) last.set('for' + l.id, { site: q, event: e, step: p.stepOf[e], loop: true, rounds: l.rounds.length, line: q.line, text: s.line(q), times: 1 }); }
    // the check that let this very piece be written is right: it was written
    const mine = to < p.n ? new Set(this.around(p.stepOf[to]).map(c => c.event)) : new Set(), checks = [...last.values()].filter(c => !mine.has(c.event)).sort((a, b) => a.event - b.event).slice(-200);
    if (!checks.length && !empty.length) return { found: true, between: true, ...this.place(Math.max(0, step)), next: to < p.n && p.stepOf[to] >= 0 ? this.place(p.stepOf[to]) : null };
    return { ...this.place(Math.max(0, step)), gap: true, next: to < p.n && p.stepOf[to] >= 0 ? this.place(p.stepOf[to]) : null, first: from < 0, used: empty.map(u => this.words(u)), things: [], skipped: [], way: [], checks: checks.map(c => ({ ...this.checkWords(c), times: c.times, rounds: c.rounds })), go: { used: empty, checks, skipped: [], things: [] } };
  }
  /** lines.append(part): when was the piece before this one put into the list? */
  gapOf(x, key, e) {
    const { p, d } = this, all = this.piece && LISTS.has(x.kind) ? d.fields(x, e, 2000) : [], i = all.findIndex(q => q.key === key), text = i < 0 ? null : plainOf(d, p.raw(all[i].val));
    if (!text || !this.piece.whole.startsWith(text.s, this.piece.at)) return null;
    const w = p.fieldAt(x, key, e), b = i ? p.fieldAt(x, all[i - 1].key, e) : null, from = b ? b.event : x.born;
    return w && w.event > from ? { from, to: w.event, empty: [] } : null;
  }
  /** text = text + part, and the wrong place is the begin of the part: when was the text before it written? */
  gapIn(used, stop) {
    const { p, d, s } = this, { piece } = this, to = s.get(stop.site), name = to && to.set ? to.name : stop.name;
    if (!piece || !name || stop.event < 0) return null;
    for (const u of used) {
      const q = s.get(u.site), x = q && q.kind === 'name' && q.name === name ? plainOf(d, u.raw) : null, w = x && piece.whole.startsWith(x.s) && piece.at >= x.size && !piece.whole.slice(x.size, piece.at).trim() ? p.varAt(p.calls[u.call], q.name, u.event) : null;
      if (w && w.event < stop.event) return { from: w.event, to: stop.event, empty: [] };
    }
    return null;
  }
  callerOf(c) { return c.via >= 0 ? this.p.stepOf[c.via] : c.by; }
  place(n) { const { p, v } = this, s = p.steps[n], c = p.calls[s.call]; return { step: n, call: s.call, fn: c.module ? '' : c.fn, file: v.short(s.file), line: s.line, to: this.lastLine(s), text: (v.lines(s.file)[s.line - 1] || '').trim(), loops: v.story.loopsAt(n).slice(0, 2).map(l => ({ line: l.line, round: l.late ? 0 : v.story.roundOf(l, n) + 1 })) }; }
  /** The last line of a simple statement with many lines */
  lastLine(s) { const q = this.s.get(s.site); return q && (q.kind === 'line' || q.kind === 'expr') ? q.endLine : s.line; }
  words(u) { const name = short(u.name, 60); return { name, value: short(this.d.text(u.raw, u.event, u.name, 200), 200) }; }
  checkWords(c) {
    if (c.comp) { const n = c.step, f = this.v.story.fill(c.test, n, c.event + 1); return { line: c.site.line, file: this.v.short(this.s.pathOf(c.site)), text: short(f ? f.plain : this.s.text(c.site), 90), filled: f && f.any && f.text !== f.plain ? short(f.text, 90) : '', yes: c.yes, comp: true, then: { line: c.site.line, text: '' } }; }
    if (c.loop) return { line: c.site.line, file: this.v.short(this.s.pathOf(c.site)), text: short(this.s.text(this.s.get(c.site.value)), 90), filled: '', loop: true, yes: false, then: { line: c.line, text: c.text } };
    const n = c.step, f = this.v.story.fill(c.site.test, n, c.event); return { line: c.site.line, file: this.v.short(this.s.pathOf(c.site)), text: short(f ? f.plain : this.s.text(this.s.get(c.site.test)), 90), filled: f && f.any && f.text !== f.plain ? short(f.text, 90) : '', yes: this.t.valueAt(c.event) === '1', ends: !!c.ends, then: c.text ? { line: c.line, text: c.text } : undefined };
  }
  showCheck(c) {
    const n = c.step, used = this.used({ parts: [c.loop ? c.site.value : c.test || c.site.test], event: c.event, call: this.p.steps[n].call }), q = { ...this.place(n), check: { ...this.checkWords(c), rounds: c.rounds || 0 }, used: used.map(u => this.words(u)), checks: [], skipped: [], things: [], way: [] };
    if (c.site.line !== q.line) { q.line = c.site.line; q.text = this.s.line(c.site); }
    return { ...q, go: { used, checks: [], skipped: [], things: [] } };
  }
  showStep(n) { return this.show({ stop: { step: n, event: this.p.endOf(n), call: this.p.steps[n].call }, used: this.tops(n), way: [], raw: null }); }
  /** Makes plain data for the screen */
  show(g) {
    const { p, d, t } = this, way = this.wayOf(g.way);
    if (g.lost) return { lost: true, way };
    const { stop } = g, n = stop.step, place = this.place(n), site = stop.site ? this.s.get(stop.site) : null;
    if (site && site.line && site.line !== place.line && this.s.pathOf(site) === p.steps[n].file) { place.line = site.line; place.text = this.s.line(site); }
    let skipped = [], things = [];
    if (site && site.set && site.kind === 'name' && stop.call >= 0) { const f = this.home(site), all = this.setters('name', site.name).filter(w => w !== site && this.home(w) === f); skipped = this.skipped(all, stop.event, stop.until, site.scope === 'l' && all.every(w => w.scope === 'l') ? stop.call : null); }
    // return False at the end of a function: which check said no before, so another return line did not run?
    const st = this.s.get(p.steps[n].site), call = p.calls[p.steps[n].call];
    if (st && (st.name === 'return' || stop.kind === 'nothing') && !skipped.length) skipped = this.skipped(this.s.list.filter(w => w && w.kind === 'line' && w.name === 'return' && w.id !== st.id && this.s.functionOf(w.id).id === call.site), call.at, p.endOf(n) + 1, call.id);
    const { field } = g;                                       // it still had an older value: which check said no, so nobody changed it?
    if (field && !skipped.length) {
      const places = field.puts ? this.putters(field.name, field.all) : this.setters('attr', field.name).slice(0, 30);
      skipped = this.skipped(places, field.since, field.until, null);
      // node.setComment(x): the check is not in setComment(), it is around the lines that call it
      const small = new Set(places.map(w => this.s.functionOf(w.id)).filter(f => f && f.name && !this.d.lang.maker.test(f.name)).map(f => f.name.split('.').pop()));
      if (!skipped.length && small.size) skipped = this.skipped(this.s.list.filter(w => w && w.kind === 'call' && w.method && small.has(w.name)).slice(0, 60), field.since, field.until, null);
    }
    if (stop.until && stop.step >= 0 && stop.event >= 0 && !g.placed) { const end = this.loopEnd(stop); if (end && !skipped.some(x => x.event === end.event)) skipped.push(end); }
    if (g.list && !skipped.length) skipped = this.compTests(g.list.id);
    if (g.list) things = d.fields(g.list, g.event, 60).map(f => ({ key: f.key, name: this.r.nameOf(g.list, f.key), raw: p.raw(f.val), event: g.event }));
    const checks = [...(g.tests || []), ...this.around(n).slice(0, 2)], used = g.used || [];
    return { ...place, placed: !!g.placed, value: g.raw ? short(d.text(stop.name && stop.val && stop.kind === 'library_called' ? stop.val : g.raw, stop.until || stop.event, stop.name || '', 240), 240) : '', name: stop.name || '', why: stop.why || '', given: stop.kind === 'library_called', lib: stop.lib || '', way,
      used: used.map(u => this.words(u)), checks: checks.map(c => this.checkWords(c)), skipped: skipped.map(c => this.checkWords(c)), things: things.map(x => this.words(x)), go: { used, checks, skipped, things, list: g.list, event: g.event }, miss: !!this.gap && !g.list };
  }
  wayOf(way) { const out = []; for (const q of way) { if (q.step === undefined || q.step < 0 || !q.line) continue; const file = this.v.short(q.file), l = out[out.length - 1]; if (!l || l.line !== q.line || l.file !== file) out.push({ step: q.step, file, line: q.line, text: (this.v.lines(q.file)[q.line - 1] || '').trim(), same: !!q.same, value: q.val ? short(this.d.text(q.val, q.event || this.p.endOf(q.step), '', 80), 80) : '' }); } return out.length > 12 ? [...out.slice(0, 4), { more: out.length - 11 }, ...out.slice(-7)] : out; }
}

module.exports = { Why, printed };
