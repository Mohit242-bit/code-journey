'use strict';
// Where did a value come from? We go back from the place where it is, to the line where it was made.
// Every step back uses what the diary says. If the diary does not say it, the trail ends, and we say so.
const { OP, STATEMENTS } = require('./read');
const { placeFrom, LISTS } = require('./data');

const PUTS = new Set(['append', 'appendleft', 'add', 'insert', 'put', 'put_nowait', 'heappush', 'setdefault', 'push', 'unshift', 'set', 'offer', 'addFirst', 'addLast', 'offerFirst', 'offerLast', 'putIfAbsent', 'extend', 'update', 'replace', 'setattr']);
// These only give their input in another form. If the result is wrong, the input was wrong: we go on to the input
const TURNS = /^(int|float|str|list|tuple|dict|set|sorted|reversed|split|rsplit|splitlines|partition|rpartition|strip|lstrip|rstrip|lower|upper|title|capitalize|casefold|encode|decode|copy|deepcopy|loads|strptime|fromisoformat|Decimal|Fraction|Number|parseInt|parseFloat|String|trim|toLowerCase|toUpperCase|slice|parse|toString|valueOf|intValue|doubleValue|toList|round)$/;
const MOST = 60;

class Trail {
  constructor(play, data) { this.p = play; this.d = data; this.t = play.tape; this.s = play.sites; }

  /** The way of the value that is at this place after event e. The newest stop first: [{kind, event, call, site, line, file, name, val, made, parts}] */
  who(addr, e) {
    const at = placeFrom(addr);
    return this.follow('object' in at ? { object: at.object, key: at.word, e } : { call: at.call, name: this.t.words[at.word], e });
  }
  /** The way of the value of an expression that was calculated before event e. */
  ofSite(site, e, call) { const out = [], next = this.source(site, e, call, out, {}, true); return next ? this.follow(next, out) : out; }

  follow(now, out = []) {
    const seen = new Set();
    while (now && out.length < MOST) {
      const id = now.object !== undefined ? `o${now.object}:${now.key}:${now.e}` : `c${now.call}:${now.name}:${now.e}`;
      if (seen.has(id)) break;
      seen.add(id);
      now = now.object !== undefined ? this.field(now, out) : this.variable(now, out);
    }
    return out;
  }
  add(out, stop) { const s = this.p.stepOf[stop.event]; out.push({ made: false, name: '', ...stop, step: stop.step !== undefined ? stop.step : s, file: stop.file || (s >= 0 ? this.p.steps[s].file : ''), line: stop.line || this.lineOf(stop, s) }); return out[out.length - 1]; }
  lineOf(stop, s) { const x = stop.site && this.s.get(stop.site); return x ? x.line : s >= 0 ? this.p.steps[s].line : 0; }

  // ---------------------------------------------------------------- a variable

  variable({ call, name, e }, out) {
    const { p, t } = this, c = p.calls[call], w = c && p.varAt(c, name, e);
    if (!w) return null;
    const op = t.op[w.event], raw = p.raw(w.val);
    if (op === OP.p) return this.argument(c, name, w, out);
    if (w.site === -1) { this.add(out, { kind: 'unseen', event: w.event, name, val: raw, made: true, lost: true }); return null; }
    if (op === OP.N) { this.add(out, { kind: 'long_ago', event: w.event, name, val: raw, made: true, step: -1, line: c.line, file: c.file }); return null; }
    const s = this.s.get(w.site);
    if (!s) return null;
    if (s.module !== undefined) {                              // from shop import price
      const m = this.moduleOf(s.module), x = m && p.calls[m.call];
      this.add(out, { kind: 'made', event: w.event, call, site: s.id, name, val: raw, made: !x });
      return x && x.vars.has(s.what) ? { call: x.id, name: s.what, e: w.event } : null;
    }
    return this.assigned(s, w.event, call, name, raw, out);
  }
  moduleOf(name) { for (const [f, id] of this.p.modules) { const x = this.s.files[f]; if (x && x.path.replace(/(\/__init__)?\.py$/, '').endsWith('/' + name.replace(/^\.+/, '').replace(/\./g, '/'))) return { call: id }; } return null; }

  // name = …, a.b = …, a[i] = …, for name in …
  assigned(s, event, call, name, raw, out) {
    if (!s.from) { this.add(out, { kind: 'made', event, call, site: s.id, name, val: raw, made: true, parts: s.rest ? [s.rest] : undefined }); return null; }
    if (s.each) return this.fromLoop(s, event, call, name, raw, out);
    const stop = this.add(out, { kind: 'copied', event, call, site: s.id, name, val: raw });
    if (s.nth !== undefined) return this.nth(s.from, s.nth, event, call, raw, stop);
    return this.source(s.from, event, call, out, stop);
  }
  // a, b = something: take part number n of it
  nth(from, n, event, call, raw, stop) {
    const at = this.p.lastAt(from, event, call), x = at >= 0 ? this.d.objectOf(this.p.raw(this.t.val[at])) : null, f = x && this.d.field(x, String(n < 0 ? this.d.size(x, at) + n : n), at);      // a, *b, c = …: c is counted from the end
    if (f && this.p.raw(f.val) === raw) return { object: x.id, key: f.key, e: at, soft: true };
    stop.kind = 'made'; stop.made = true; stop.parts = [from]; this.nameLibrary(stop, from, event, call);
    return null;
  }
  nameLibrary(stop, from, event, call) { const s = this.s.get(from); if (s.kind === 'call') { stop.kind = 'library_gave'; stop.lib = s.name; stop.parts = s.args.map(a => a[1]); } void event; void call; }

  // The function got it as an argument: where was it called?
  argument(c, name, w, out) {
    const { p, t } = this, raw = p.raw(w.val), site = this.s.get(c.site), params = site.params || [], up = c.via >= 0 ? this.s.get(t.a[c.via]) : null, k = params.findIndex(x => x.replace(/^\*+/, '') === name);
    const stop = this.add(out, { kind: 'given', event: w.event, call: c.parent, site: up ? up.id : 0, fn: c.fn, name, val: raw, step: c.by, file: c.by >= 0 ? p.steps[c.by].file : c.file, line: up ? up.line : c.by >= 0 ? p.steps[c.by].line : c.line });
    if (!up || !c.own_) { stop.kind = 'library_called'; stop.lib = up ? up.name : ''; stop.made = true; if (up) stop.parts = [up.of, ...up.args.map(a => a[1])].filter(Boolean); return null; }
    const from = this.argumentOf(c, up, params, k);
    if (from === 'self') { if (!up.method || /(^|\.)__init__$/.test(c.fn)) { stop.kind = 'new'; stop.made = true; return null; } return this.source(this.s.get(up.of).id, c.at, c.parent, out, {}); }
    if (from === 'default') { stop.kind = 'default'; stop.made = true; stop.file = c.file; stop.line = c.line; return null; }
    if (!from) { stop.made = true; return null; }
    return this.source(from, c.at, c.parent, out, stop, true);
  }
  /** Which argument of the call fills parameter number k? The number of its place, 'self', 'default', or 0 if we do not know. */
  argumentOf(c, up, params, k) {
    const name = params[k], site = this.s.get(c.site), bound = !!site.class_ && !/^(cls)$/.test(params[0]) ? this.isBound(c, up, params) : params[0] === 'cls';
    if (k < 0 || name[0] === '*') return 0;
    if (bound && k === 0) return 'self';
    const word = up.args.find(a => a[0] === name);
    if (word) return word[1];
    const plain = up.args.filter(a => a[0] === '' || a[0] === '*'), i = k - (bound ? 1 : 0), star = plain.findIndex(a => a[0] === '*');
    if (star >= 0 && star <= i) return 0;
    if (i < plain.length) return plain[i][1];
    return up.args.some(a => a[0] === '**' || a[0] === '*') ? 0 : 'default';
  }
  isBound(c, up, params) { const given = up.args.filter(a => a[0] === '').length; return !(up.method && given === params.length && /^[A-Z]/.test(this.s.text(this.s.get(up.of)))); }      // Shop.add(shop, 3) is not bound, shop.add(3) is

  // ---------------------------------------------------------------- a field of an object, a place in a list, a key of a dictionary

  field({ object, key, e, soft }, out) {
    const { p, t } = this, x = p.objects.get(object), w = x && p.fieldAt(x, key, e);
    if (!w || w.val < 0) return null;
    const raw = p.raw(w.val), name = this.nameOf(x, key), base = { event: w.event, name, val: raw };
    if (w.cause === x.born) return this.born(x, key, w, base, out, soft);
    if (w.cause < 0) { this.add(out, { ...base, kind: 'unseen', made: true, lost: true }); return null; }
    if (t.op[w.cause] === OP.W) return this.assigned(this.s.get(t.a[w.cause]), w.cause, p.callAt(w.cause), this.s.text(this.s.get(t.a[w.cause])) || name, raw, out);
    return this.byLibrary(x, key, w, base, out);
  }
  nameOf(x, key) { const k = this.t.words[key]; return LISTS.has(x.kind) ? `[${k}]` : x.kind === 'dict' || x.kind === 'set' ? `[${this.d.keyText(k, 0)}]` : '.' + k; }

  // items.append(x), heapq.heappush(h, x), items.sort()
  byLibrary(x, key, w, base, out) {
    const { p, t } = this, s = this.s.get(t.a[w.cause]), call = p.callAt(w.cause), raw = p.raw(w.val);
    const owner = s.method ? this.s.text(this.s.get(s.of)) : s.args[0] ? this.s.text(this.s.get(s.args[0][1])) : '', stop = this.add(out, { ...base, name: owner && owner.length < 30 ? owner + base.name : base.name, kind: 'inside', call, site: s.id, lib: s.name, event: w.cause });
    if (PUTS.has(s.name)) {
      for (const a of [...s.args].reverse()) {
        const at = this.valueOf(a[1], w.event, call);
        if (at === raw) { stop.kind = 'put'; return this.source(a[1], w.event, call, out, stop, true); }
        const o = at && this.d.objectOf(at);
        if (o && /^(extend|update)$/.test(s.name)) { const f = this.d.fields(o, w.event, 400).find(y => p.raw(y.val) === raw && (o.kind !== 'dict' || y.key === key)); if (f) { stop.kind = 'put'; return { object: o.id, key: f.key, e: w.event }; } }
      }
    }
    // Was the value somewhere else in the same list before? Then it was only moved.
    const before = LISTS.has(x.kind) ? this.d.fields(x, w.cause, 2000).filter(f => p.raw(f.val) === raw) : [];
    if (before.length === 1) { stop.kind = 'moved'; return { object: x.id, key: before[0].key, e: w.cause }; }
    stop.made = true; stop.parts = s.args.map(a => a[1]);
    return null;
  }

  // The object was made with this content: [1, x, 3], {"a": x}, Point(1, 2), text.split()
  born(x, key, w, base, out, soft) {
    const { p } = this, b = this.bornIn(x), raw = p.raw(w.val), s = b.site;
    if (!s) { this.add(out, { ...base, kind: 'made', made: true }); return null; }
    const call = b.call, k = this.t.words[key];
    if (s.kind === 'build') {
      let from = 0;
      if (s.keys) { s.keys.forEach((q, i) => { if (q && this.valueOf(q, b.event, call) === k) from = s.parts[i]; }); } else if (s.name !== 'set' && !s.parts.includes(0)) from = s.parts[+k];
      if (from && soft) return this.source(from, b.event, call, out, out[out.length - 1] || {});
      const stop = this.add(out, { ...base, kind: 'copied', call, site: from || s.id, event: b.event, made: !from });       // the line of this one thing, if the list has many lines
      if (from) return this.source(from, b.event, call, out, stop, true);
      stop.kind = 'made'; return null;
    }
    if (s.kind === 'call') {
      const order = x.kind === 'object' ? x.order.indexOf(key) : -1, named = s.args.find(a => a[0] === k), a = named ? named[1] : order >= 0 && s.args[order] && s.args[order][0] === '' ? s.args[order][1] : 0;
      const stop = this.add(out, { ...base, name: '', kind: 'library_gave', lib: s.name, call, site: s.id, event: b.event, made: true, parts: s.args.map(q => q[1]) });
      if (a && this.valueOf(a, b.event, call) === raw) { stop.kind = 'given'; stop.fn = s.name; stop.made = false; return this.source(a, b.event, call, out, stop, true); }
      // sorted(x), list(x), x.copy(): the same value was in the other list
      for (const q of [...(s.method ? [s.of] : []), ...s.args.map(z => z[1])]) { const o = this.d.objectOf(this.valueOf(q, b.event, call) || 'u'), same = o && this.d.fields(o, b.event, 2000).filter(f => p.raw(f.val) === raw && (o.kind !== 'dict' || f.key === key)); if (same && same.length === 1) { stop.kind = 'moved'; stop.made = false; return { object: o.id, key: same[0].key, e: b.event }; } }
      return this.turned(s, stop, out);
    }
    const from = s.kind === 'comp' ? this.partOfComp(x, k, raw, b, s) : null;
    if (from) return this.source(from.site, from.event + 1, call, out, this.add(out, { ...base, kind: 'copied', call, site: s.id, event: b.event }));
    this.add(out, { ...base, kind: 'made', call, site: s.id, event: b.event, made: true, parts: s.kind === 'comp' ? s.lists.map(l => l[0]) : s.parts ? s.parts.filter(Boolean) : undefined });
    return null;
  }
  // [f(x) for x in list]: thing number k was calculated in round number k
  partOfComp(x, k, raw, b, s) {
    const { p, t } = this, site = s.parts[s.parts.length - 1], q = this.s.get(site), size = this.d.size(x, b.event);
    if (!q || q.kind === 'const' || size > 2000) return null;
    let e = b.event;
    for (let i = size - 1, left = size + 50; left > 0; i--, left--) {
      e = p.lastAt(site, e, b.call, [OP.v, OP.a]);
      if (e < 0) return null;
      if ((!LISTS.has(x.kind) || i === +k) && p.raw(t.val[e]) === raw) return { site, event: e };
      if (LISTS.has(x.kind) && i <= +k) return null;
    }
    return null;
  }
  // text.split(","), int(text): where does the text come from?
  turned(s, stop, out) {
    if (!TURNS.test(s.name)) return null;
    const input = s.method && !/^(loads|parse|deepcopy|strptime|fromisoformat|valueOf|parseInt)$/.test(s.name) ? s.of : s.args[0] && s.args[0][1], q = input && this.s.get(input), length = out.length;
    if (!q || q.kind === 'const') return null;
    const kind = stop.kind, next = this.source(input, stop.event + 1, stop.call, out, { kind: 'copied' }, true);
    if (next || out.length > length) { stop.kind = 'turned'; stop.made = false; return next; }
    stop.kind = kind;
    return null;
  }
  /** Which place in the source text made this object? */
  bornIn(x) {
    if (x.from) return x.from;
    const { p, t } = this, raw = 'o' + x.id, step = p.stepOf[x.born], call = p.callAt(x.born);
    // name, *rest = line.split(): rest is made by Python itself, and the first thing that we see is the name that gets it
    for (let e = x.born; e < p.n && e < x.born + 200 && p.stepOf[e] <= step; e++) if (t.op[e] === OP.v && p.raw(t.val[e]) === raw) break; else if (t.op[e] === OP.w && p.raw(t.val[e]) === raw) return x.from = { site: null, put: this.s.get(t.a[e]), event: e, call, own: false };
    for (let e = x.born; e < p.n && e < x.born + 4000 && p.stepOf[e] <= step + 1; e++) if ((t.op[e] === OP.v || t.op[e] === OP.q || t.op[e] === OP.a) && p.raw(t.val[e]) === raw) { const s = this.s.get(t.a[e]); return x.from = { site: s && (s.kind === 'build' || s.kind === 'call' || s.kind === 'comp' || s.kind === 'math' || s.kind === 'item') ? s : null, event: e, call, own: !!s && s.kind === 'build' }; }
    return x.from = { site: null, event: x.born, call, own: false };
  }

  // ---------------------------------------------------------------- for x in …

  fromLoop(s, event, call, name, raw, out) {
    const { p } = this, at = p.lastAt(s.from, event, call), loop = p.steps[p.stepOf[event]], round = loop.round, list = at >= 0 ? this.d.objectOf(p.raw(this.t.val[at])) : null;
    const stop = this.add(out, { kind: 'taken', event, call, site: s.id, name, val: raw, from: this.s.text(this.s.get(s.from)) });
    const inside = (o, i, n) => {                              // thing number i of the list, and of that thing the part n
      const f = o && (LISTS.has(o.kind) ? this.d.field(o, String(i), event) : null);
      if (!f) return null;
      if (n === undefined) return p.raw(f.val) === raw ? { object: o.id, key: f.key, e: event } : null;
      const y = this.d.objectOf(p.raw(f.val)), g = y && this.d.field(y, String(n < 0 ? this.d.size(y, event) + n : n), event);
      return g && p.raw(g.val) === raw ? { object: y.id, key: g.key, e: event } : null;
    };
    if (list && round !== undefined) { const x = inside(list, round, s.nth); if (x) return x; }
    const it = this.s.get(s.from);
    if (it.kind === 'call' && round !== undefined) {
      const arg = i => { const a = it.args[i]; return a ? this.d.objectOf(this.valueOf(a[1], event, call) || 'u') : null; };
      if (it.name === 'range') { stop.kind = 'counts'; stop.made = true; stop.parts = it.args.map(a => a[1]); return null; }
      if (it.name === 'enumerate') { if (s.nth === 0) { stop.kind = 'counts'; stop.made = true; return null; } const x = s.nth === 1 && inside(arg(0), round); if (x) return x; }
      if (it.name === 'zip') { const x = inside(arg(s.nth), round); if (x) return x; }
      if (it.name === 'reversed') { const o = arg(0), x = o && inside(o, this.d.size(o, event) - 1 - round, s.nth); if (x) return x; }
      if (it.name === 'items' || it.name === 'values') {
        const o = this.d.objectOf(this.valueOf(it.of, event, call) || 'u'), f = o && o.kind === 'dict' ? this.d.fields(o, event, round + 1)[round] : null;
        if (f && (it.name === 'values' || s.nth === 1) && p.raw(f.val) === raw) return { object: o.id, key: f.key, e: event };
      }
      const g = this.yielded(event, call);
      if (g) { stop.kind = 'returned'; stop.fn = p.calls[g.call].fn; return g.site ? this.source(g.site, g.event, g.call, out, this.add(out, { kind: 'copied', event: g.event, call: g.call, site: g.at, name: 'return', val: raw })) : null; }
    }
    stop.made = true; stop.parts = [s.from];
    return at >= 0 && it.kind !== 'const' ? this.fromWhole(s.from, p.raw(this.t.val[at]), list, event, call, raw, out, stop) : null;
  }
  // [x + 1 for x in numbers]: x comes from numbers
  ofComp(s, at, call, raw, out, stop) {
    let c = this.s.get(s.up), l = null;
    for (; c && !STATEMENTS.has(c.kind); c = this.s.get(c.up)) if (c.kind === 'comp' && (l = c.lists.findLast(q => q[1].includes(s.name)))) break;
    if (!l) return null;
    const list = this.valueOf(l[0], at, call), o = list && this.d.objectOf(list), same = o ? this.d.fields(o, at, 2000).filter(f => this.p.raw(f.val) === raw) : [];
    if (same.length === 1) { if (stop.kind) stop.made = false; return { object: o.id, key: same[0].key, e: at }; }
    return this.fromWhole(l[0], list, o, at, call, raw, out, this.add(out, { kind: 'taken', event: at, call, site: s.id, name: s.name, val: raw, from: this.s.text(this.s.get(l[0])), made: true, parts: [l[0]] }));
  }
  // A letter comes from a text, and a line from an open file: then the way goes on with the whole text or the file
  fromWhole(site, list, o, e, call, raw, out, stop) {
    const v = list && !o ? this.d.parse(list) : null;
    if (!(v && v.plain !== undefined) && !(o && o.kind === 'other')) return null;
    const length = out.length, next = this.source(site, e, call, out, {}, true);
    if (next || out.length > length) stop.made = false;
    return next;
  }
  yielded(event, call) { const { p, t } = this; for (let e = event - 1; e > event - 60 && e >= 0; e--) if (t.op[e] === OP.y) { const c = p.callAt(e), s = this.s.get(t.a[e]); return p.calls[c].from === call || c !== call ? { call: c, event: e, site: (s.parts || [])[0], at: s.id } : null; } else if (t.op[e] === OP.f || t.op[e] === OP.s) { if (p.callAt(e) === call) return null; } return null; }

  // ---------------------------------------------------------------- an expression

  valueOf(site, e, call) { const s = this.s.get(site); if (!s) return null; if (s.kind === 'const') return s.value; const at = this.p.lastAt(site, e, call, [OP.v, OP.a]); return at < 0 ? null : this.p.raw(this.t.val[at]); }

  /** What gave this value? Fills the stop in which it was found, and says where to go on. */
  source(site, e, call, out, stop, passed) {
    const { p, t } = this, s = this.s.get(site), made = (kind, more) => { Object.assign(stop, { made: true, ...more }); if (kind && !passed) stop.kind = kind; else if (passed) this.add(out, { kind: kind || 'made', event: at >= 0 ? at : e, call, site, name: '', val: raw, made: true, ...more }); if (passed) stop.made = false; return null; };
    const at = s ? p.lastAt(site, e, call, [OP.v, OP.a]) : -1, raw = s && s.kind === 'const' ? s.value : at >= 0 ? p.raw(t.val[at]) : null;
    if (!s) return null;
    const hidden = at >= 0 && ['attr', 'item', 'math', 'compare', 'await', 'not'].includes(s.kind) ? this.hidden(at, call) : -1;      // a property, or an own __add__
    if (hidden >= 0) return this.returned(p.calls[hidden], out, stop);
    switch (s.kind) {
      case 'const': if (passed) { stop.made = true; stop.itself = true; return null; } return made('made', { itself: true });
      case 'name': {
        if (at < 0) return null;
        const c = p.owner(p.calls[call], s), w = c && p.varAt(c, s.name, at);
        if (s.scope === 'c') return this.ofComp(s, at, call, raw, out, stop) || (out.length && out[out.length - 1].made ? null : made(passed ? 'inside_list' : 'made', { parts: [] }));
        const loop = s.scope === 'f' && w && w.site > 0 && this.s.get(w.site).each ? p.loops.findLast(l => l.call === c.id && l.rounds[0] <= p.stepOf[w.event]) : null;
        if (loop && loop.last >= 0 && loop.rounds.length > 1 && p.stepOf[at] > loop.last && this.s.inside(p.calls[call].site, loop.site)) { this.add(out, { kind: 'late', event: at, call, site, name: s.name, val: raw, made: true }); return null; }
        return w ? { call: c.id, name: s.name, e: at } : null;
      }
      case 'attr': case 'item': {
        if (at < 0) return null;
        const o = t.on[at], x = o > 0 ? p.objects.get(o) : null;
        if (o < 0) { const m = p.modules.get(-1 - o); return m !== undefined ? { call: m, name: t.keyAt(at), e: at } : null; }
        if (x && x.kind !== 'other' && p.fieldAt(x, t.key[at], at) && p.raw(p.fieldAt(x, t.key[at], at).val) === raw) return { object: o, key: t.key[at], e: at };
        const k = x && s.kind === 'attr' ? this.shared(x, t.key[at], at) : null;
        if (k) return k;
        return made('made', { parts: [s.of, s.key].filter(Boolean) });
      }
      case 'and': case 'or': { for (let i = s.parts.length - 1; i >= 0; i--) { const q = this.s.get(s.parts[i]), when = q.kind === 'const' ? -1 : p.lastAt(q.id, at, call, [OP.v, OP.a]); if ((q.kind === 'const' && q.value === raw) || (when >= 0 && p.raw(t.val[when]) === raw && p.stepOf[when] >= p.stepOf[at] - 50)) return this.source(q.id, at, call, out, stop, passed); } return made('made', { parts: s.parts }); }
      case 'choice': { const y = p.lastAt(s.test, at + 1, call, [OP.t]); return this.source(s.parts[y >= 0 && t.valueAt(y) === '1' ? 0 : 1], at < 0 ? e : at + 1, call, out, stop, passed); }
      case 'walrus': return this.source(s.parts[0], e, call, out, stop, passed);
      case 'call': {
        const c = p.lastAt(site, e, call, [OP.c]), id = c >= 0 ? p.vias.get(c) : undefined, own = c >= 0 && t.keyAt(c) === '1', y = id === undefined ? null : p.calls[id];
        if (own && y && /(^|\.)__init__$/.test(y.fn)) return made('made', { parts: s.args.map(a => a[1]), object: true });
        if (own && y && !y.yields) return this.returned(y, out, stop);
        if (own) return made('made', { parts: s.args.map(a => a[1]) });
        // max(a), min(a), d.get(k), a.pop(): the same thing was in the list before
        const o = this.d.objectOf((s.method ? this.valueOf(s.of, e, call) : s.args[0] && this.valueOf(s.args[0][1], e, call)) || 'u');
        if (o && at >= 0 && /^(max|min|get|pop|popleft|heappop|next|choice|peek|shift|getOrDefault|remove|poll)$/.test(s.name)) { const f = this.d.fields(o, c, 2000).filter(q => p.raw(q.val) === raw); if (f.length === 1) { stop.kind = stop.kind === 'copied' ? 'chosen' : stop.kind; stop.lib = s.name; return { object: o.id, key: f[0].key, e: c }; } }
        made('library_gave', { lib: s.name, parts: [...(s.method ? [s.of] : []), ...s.args.map(a => a[1])] });
        const mine = passed ? out[out.length - 1] : stop;
        return mine && mine.lib === s.name ? this.turned(s, { ...mine, event: at >= 0 ? at : e, set kind(v) { mine.kind = v; }, get kind() { return mine.kind; }, set made(v) { mine.made = v; } }, out) : null;
      }
      case 'await': { const h = at >= 0 ? this.hidden(at, call) : -1; if (h >= 0) return this.returned(p.calls[h], out, stop); return this.source(s.parts[0], e, call, out, stop, passed); }
      default: return made('made', { parts: (s.parts || (s.lists ? s.lists.map(l => l[0]) : [])).filter(Boolean) });
    }
  }
  shared(x, key, e) { for (const k of this.p.objects.values()) if (k.kind === 'class' && k.type === x.type && this.p.fieldAt(k, key, e)) return { object: k.id, key, e }; return null; }      // Shop.count, read as self.count
  hidden(at, call) { const { t, p } = this; let e = at - 1; while (e >= 0 && (t.op[e] === OP.n || t.op[e] === OP.o || t.op[e] === OP.z || t.op[e] === OP.d || t.op[e] === OP.U)) e--; if (e < 0 || t.op[e] !== OP.l) return -1; const id = p.byRec.get(t.a[e]), c = p.calls[id]; return c && c.parent === call && c.ok ? id : -1; }
  returned(c, out, stop) {
    if (stop.kind === 'copied' || stop.kind === 'given' || stop.kind === 'put') { if (stop.kind === 'copied') { stop.kind = 'returned'; stop.fn = c.fn; } }
    if (!c.back || !c.back.site) { const s = this.add(out, { kind: 'nothing', event: c.end >= 0 ? c.end : c.at, call: c.id, name: '', fn: c.fn, val: 'n', made: true, parts: this.checksOfReturns(c), step: c.last, file: c.file, line: c.last >= 0 ? this.p.steps[c.last].line : c.line }); void s; return null; }
    const mine = this.add(out, { kind: 'copied', event: c.back.event, call: c.id, site: c.back.site, name: 'return', val: this.p.raw(c.back.val) });
    return this.source(c.back.site, c.back.event, c.id, out, mine);
  }

  // find() came to its end without "return": which checks said no to its return lines?
  checksOfReturns(c) {
    const out = [];
    for (const s of this.s.list) {
      if (!s || s.kind !== 'line' || s.name !== 'return' || this.s.functionOf(s.id).id !== c.site) continue;
      for (let q = s; q && q.id !== c.site; q = this.s.get(q.up)) { const up = this.s.get(q.up); if (q.kind === 'branch' && up && up.kind === 'if') { out.push(up.test); break; } }
    }
    return out;
  }

  // ---------------------------------------------------------------- what is it made of?

  /** The parts of a calculated value: [{ site, text, val, event, call }]. Constants are left out. */
  parts(stop) {
    const out = [], seen = new Set(), add = (site, deep) => {
      const s = this.s.get(site);
      if (!s || s.kind === 'const' || out.length >= 6 || deep > 6) return;
      if (['name', 'attr', 'item', 'call'].includes(s.kind)) {
        const e = this.p.lastAt(site, stop.event + 1, stop.call, [OP.v, OP.a]), raw = e >= 0 ? this.p.raw(this.t.val[e]) : null;
        if (raw === null || raw[0] === 'k' || raw[0] === 'm') { for (const k of s.kind === 'call' ? s.args.map(a => a[1]) : []) add(k, deep + 1); return; }
        const text = this.s.text(s);
        if (!seen.has(text)) { seen.add(text); out.push({ site, text, val: raw, event: e, call: stop.call }); }
        return;
      }
      for (const k of s.parts || (s.args || []).map(a => a[1]) || []) add(k, deep + 1);
    };
    for (const k of stop.parts || []) add(k, 0);
    return out;
  }
}

module.exports = { Trail, PUTS };
