'use strict';
// Where did a value come from? We go back from the place where it is, to the line where it was made.
// Every step back uses what the diary says. If the diary does not say it, the trail ends, and we say so.
const { OP, STATEMENTS } = require('./read');
const { placeFrom, LISTS } = require('./data');
const { nameOf } = require('./play');

const PUTS = new Set(['append', 'appendleft', 'add', 'insert', 'put', 'put_nowait', 'heappush', 'setdefault', 'push', 'unshift', 'set', 'offer', 'addFirst', 'addLast', 'offerFirst', 'offerLast', 'putIfAbsent', 'extend', 'update', 'replace', 'setattr', 'splice', 'fill', 'assign']);
// These only give their input in another form. If the result is wrong, the input was wrong: we go on to the input
const TURNS = /^(int|float|str|list|tuple|dict|set|sorted|reversed|split|rsplit|splitlines|partition|rpartition|strip|lstrip|rstrip|lower|upper|title|capitalize|casefold|encode|decode|copy|deepcopy|loads|strptime|fromisoformat|Decimal|Fraction|Number|parseInt|parseFloat|String|trim|toLowerCase|toUpperCase|slice|parse|toString|valueOf|intValue|doubleValue|toList|round|floor|ceil|trunc|abs|toFixed|toPrecision|padStart|padEnd|trimStart|trimEnd|from|entries|values|keys|concat|flat|toSorted|toReversed|structuredClone|stringify|toISOString|toJSON|toLocaleString|toLocaleDateString|toDateString)$/;
const BY_VALUE = /^(loads|parse|stringify|deepcopy|strptime|fromisoformat|valueOf|parseInt|parseFloat|from|entries|values|keys|round|floor|ceil|trunc|abs|copy)$/;      // JSON.parse(text), Math.round(x): the input is between the brackets
const CALLS_BACK = /^(map|forEach|filter|find|findIndex|findLast|findLastIndex|some|every|flatMap|from)$/;
const MOST = 60;

class Trail {
  /** plain: stop at every line that made something new, and do not choose one of its parts */
  constructor(play, data, plain = false) { this.p = play; this.d = data; this.t = play.tape; this.s = play.sites; this.plain = plain; }

  /** The way of the value that is at this place after event e. The newest stop first: [{kind, event, call, site, line, file, name, val, made, parts}] */
  who(addr, e) {
    const at = placeFrom(addr);
    return this.follow('object' in at ? { object: at.object, key: at.word, e } : { call: at.call, name: this.t.words[at.word], e });
  }
  /** The way of the value of an expression that was calculated before event e. */
  ofSite(site, e, call) { const out = [], next = this.source(site, e, call, out, {}, true); return next ? this.follow(next, out) : out; }

  follow(now, out = []) {
    const seen = new Set();
    const before = [];
    while (now && out.length < MOST) {
      if (now.object !== undefined && this.lostInSwap(now, before, out)) break;
      const id = now.object !== undefined ? `o${now.object}:${now.key}:${now.e}` : `c${now.call}:${now.name}:${now.e}`;
      if (seen.has(id)) break;
      seen.add(id);
      now = now.object !== undefined ? this.field(now, out) : this.variable(now, out);
      const [a, b] = out.slice(-2);
      if (b && a.again && b.again && a.site === b.site) out.splice(-2, 1);       // the same line in every round of a loop: only the first round is interesting
    }
    return out;
  }
  /** a[i] = a[j]; a[j] = a[i];   The value came back to the place where it was: the other one was written over, and is gone */
  lostInSwap(now, before, out) {
    const { p, t } = this, x = p.objects.get(now.object), w = x && p.fieldAt(x, now.key, now.e), [a, b] = before.slice(-2), last = out[out.length - 1];
    before.push({ ...now, w });
    if (!a || !b || !w || !b.w || a.object !== now.object || b.object !== now.object || a.key !== now.key || b.key === now.key || t.op[b.w.cause] !== OP.W || t.op[a.w.cause] !== OP.W || !last || last.event !== b.w.cause) return false;
    if (p.callAt(a.w.cause) !== p.callAt(b.w.cause) || p.stepOf[a.w.cause] - p.stepOf[b.w.cause] > 2) return false;
    const old = p.fieldAt(x, b.key, b.w.event - 1);
    if (!old || old.val < 0 || p.raw(old.val) === p.raw(b.w.val)) return false;
    Object.assign(last, { kind: 'setting', made: true, name: '', why: `this line writes over ${this.d.text(p.raw(old.val), last.event, '', 30)}, and nobody kept it. The next line then only gets ${this.d.text(p.raw(b.w.val), last.event, '', 30)} back` });
    return true;
  }
  add(out, stop) { const s = this.p.stepOf[stop.event]; out.push({ made: false, name: '', ...stop, step: stop.step !== undefined ? stop.step : s, file: stop.file || (s >= 0 ? this.p.steps[s].file : ''), line: stop.line || this.lineOf(stop, s) }); return out[out.length - 1]; }
  lineOf(stop, s) { const x = stop.site && this.s.get(stop.site); return x ? x.line : s >= 0 ? this.p.steps[s].line : 0; }

  // ---------------------------------------------------------------- a variable

  variable({ call, name, e }, out) {
    const { p, t } = this, c = p.calls[call], w = c && p.varAt(c, name, e);
    if (!w) return null;
    const op = t.op[w.event], raw = p.raw(w.val);
    if (op === OP.p) return this.argument(c, name, w, out);
    const date = w.site === -1 && raw[0] === 'r' ? this.changedDate(w.event, raw) : null;
    if (date) { this.add(out, { ...date, val: raw, made: true }); return null; }
    if (w.site === -1) { this.add(out, { kind: 'unseen', event: w.event, name, val: raw, made: true, lost: true }); return null; }
    if (op === OP.N) { this.add(out, { kind: 'long_ago', event: w.event, name, val: raw, made: true, step: -1, line: c.line, file: c.file }); return null; }
    const s = this.s.get(w.site);
    if (!s) return null;
    if (s.module !== undefined) {                              // from shop import price
      const m = this.moduleOf(s.module, s), x = m && p.calls[m.call];
      this.add(out, { kind: 'made', event: w.event, call, site: s.id, name, val: raw, made: !x });
      return x && x.vars.has(s.what) && p.raw((p.varAt(x, s.what, w.event) || { val: -1 }).val) === raw ? { call: x.id, name: s.what, e: w.event } : null;
    }
    return this.assigned(s, w.event, op === OP.w ? p.callAt(w.event) : call, name, raw, out);      // perhaps an inner function changed a variable of the outer one
  }
  moduleOf(name, s) { const { lang } = this.d; for (const [f, id] of this.p.modules) { const x = this.s.files[f]; if (x && lang.isModule ? lang.isModule(x.path, name, this.s.pathOf(s)) : x && x.path.replace(/(\/__init__)?\.py$/, '').endsWith('/' + name.replace(/^\.+/, '').replace(/\./g, '/'))) return { call: id }; } return null; }

  // name = …, a.b = …, a[i] = …, for name in …
  assigned(s, event, call, name, raw, out) {
    if (!s.from) { this.add(out, { kind: 'made', event, call, site: s.id, name, val: raw, made: true, parts: s.rest ? [s.rest] : undefined }); return null; }
    if (s.each) return this.fromLoop(s, event, call, name, raw, out);
    const stop = this.add(out, { kind: 'copied', event, call, site: s.id, name, val: raw });
    if (s.nth !== undefined) return this.nth(s.from, s.nth, event, call, raw, stop);
    if (s.path) return this.path(this.valueOf(s.from, event, call), s.path, event, raw, stop) || (stop.kind = 'made', stop.made = true, stop.parts = [s.from], null);
    return this.source(s.from, event, call, out, stop);
  }
  // a, b = something: take part number n of it
  nth(from, n, event, call, raw, stop) {
    const at = this.p.lastAt(from, event, call), x = at >= 0 ? this.d.objectOf(this.p.raw(this.t.val[at])) : null, f = x && this.d.field(x, String(n < 0 ? this.d.size(x, at) + n : n), at);      // a, *b, c = …: c is counted from the end
    if (f && this.p.raw(f.val) === raw) return { object: x.id, key: f.key, e: at, soft: true };
    stop.kind = 'made'; stop.made = true; stop.parts = [from]; this.nameLibrary(stop, from, event, call);
    return null;
  }
  // const { a: { b } } = something: go to something.a.b
  path(whole, path, event, raw, stop) {
    let x = whole && this.d.objectOf(whole), f = null;
    for (const [i, name] of path.entries()) {
      f = x && name !== null ? this.d.field(x, String(name), event) : null;
      if (!f || i === path.length - 1) break;
      x = this.d.objectOf(this.p.raw(f.val));
    }
    if (f && this.p.raw(f.val) === raw) { if (stop) stop.made = false; return { object: x.id, key: f.key, e: event }; }
    if (stop && x && !f) { stop.normal = String(path[path.length - 1]); }
    return null;
  }
  nameLibrary(stop, from, event, call) { const s = this.s.get(from); if (s.kind === 'call') { stop.kind = 'library_gave'; stop.lib = s.name; stop.parts = s.args.map(a => a[1]); } void event; void call; }

  // The function got it as an argument: where was it called?
  argument(c, name, w, out) {
    const { p, t } = this, raw = p.raw(w.val), site = this.s.get(c.site), params = site.params || [], late = c.via < 0 ? this.lazy(c) : null, up = late || (c.via >= 0 ? this.s.get(t.a[c.via]) : null), k = params.findIndex(x => nameOf(x) === name), own = c.own_ || !!late;
    const stop = this.add(out, { kind: 'given', event: w.event, call: c.parent, site: up ? up.id : 0, fn: c.fn, name, val: raw, step: c.by, file: c.by >= 0 ? p.steps[c.by].file : c.file, line: up ? up.line : c.by >= 0 ? p.steps[c.by].line : c.line });
    if (up && !own && up.args) { const next = this.calledBack(c, up, site, k, raw, out, stop); if (next !== undefined) return next; }
    if (!up && c.parent < 0 && c.fn === 'main' && k === 0 && site.kind === 'function' && this.d.lang.id === 'java') {       // main(String[] args)
      const x = this.d.objectOf(raw), many = x ? this.d.size(x, w.event) : 0;
      stop.kind = 'setting'; stop.why = many ? `${name} holds the ${many === 1 ? 'word' : `${many} words`} that you typed behind the name of the program` : `${name} is empty, because the program was started without words behind its name`; stop.made = true; return null;
    }
    if (!up && c.parent < 0 && c.first >= 0 && (this.s.get(site.up) || {}).kind !== 'call') Object.assign(stop, { step: c.first, file: c.file, line: c.line });      // nobody of ours called it: the line before has nothing to do with it
    if (!up || !own) { stop.kind = 'library_called'; stop.lib = up ? up.name : ''; stop.made = true; if (up) stop.parts = [up.of, ...up.args.map(a => a[1])].filter(Boolean); return null; }
    const from = this.argumentOf(c, up, params, k);
    if (from === 'default' && raw === 'U' && !(site.normal && site.normal[k])) { stop.kind = 'missing'; stop.why = `${c.fn}() is called without ${name} here, so ${name} is undefined`; stop.made = true; return null; }       // JavaScript does not mind
    if (from === 'self') { if (!up.method || this.d.lang.maker.test(c.fn)) { stop.kind = 'new'; stop.made = true; return null; } return this.source(this.s.get(up.of).id, c.at, c.parent, out, {}); }
    if (from === 'default') { stop.kind = 'default'; stop.made = true; stop.file = c.file; stop.line = c.line; return null; }
    if (!from) { const f = this.fromStar(c, up, params, k, raw); if (f) return f; stop.made = true; return null; }
    if (site.ways && site.ways[k]) return this.path(this.valueOf(from, c.at, c.parent), site.ways[k], w.event, raw, null) || (stop.made = true, stop.parts = [from], null);
    return this.source(from, c.at, c.parent, out, stop, true);
  }
  /** for x in numbers(3): the generator begins to run when the loop asks for the first thing. The line of the loop has the call */
  lazy(c) {
    const st = c.by >= 0 && c.parent >= 0 ? this.s.get(this.p.steps[c.by].site) : null, all = st && c.fn ? this.s.list.filter(q => q && q.kind === 'call' && q.name === c.fn && this.s.inside(q.id, st.id)) : [];
    return all.length === 1 ? all[0] : null;
  }
  /** f(*args, **more): the thing in args or in more that this parameter got */
  fromStar(c, up, params, k, raw) {
    const { p, d } = this, site = this.s.get(c.site), list = q => d.objectOf(this.valueOf(q[1], c.at, c.parent) || 'u'), name = nameOf(params[k]);
    for (const q of up.args.filter(a => a[0] === '**')) { const o = list(q), f = o && d.fields(o, c.at, 400).find(y => d.keyText(this.t.words[y.key], c.at).replace(/^"|"$/g, '') === name); if (f && p.raw(f.val) === raw) return { object: o.id, key: f.key, e: c.at }; }
    const plain = up.args.filter(a => a[0] === '' || a[0] === '*'), star = plain.findIndex(a => a[0] === '*'), bound = params[0] === 'this' || (!!site.class_ && d.lang.self !== 'this' && this.isBound(c, up, params));
    if (star < 0 || plain.filter(a => a[0] === '*').length > 1) return null;
    const o = list(plain[star]), i = (site.places ? site.places[k] : k - (bound ? 1 : 0)) - star, f = o && i >= 0 ? d.field(o, String(i), c.at) : null;
    return f && p.raw(f.val) === raw ? { object: o.id, key: f.key, e: c.at } : null;
  }
  /** def f(first, *rest): rest was made by the call. Which argument is thing number k of it? */
  restOf(x, k, raw, base, out) {
    const { p, t } = this, c = p.calls[p.callAt(x.born)] || null, site = c && this.s.get(c.site), a = c && c.args.find(y => p.raw(y.val) === 'o' + x.id), params = (site && site.params) || [], at = a ? params.findIndex(y => /^(\*|\.\.\.)/.test(y) && nameOf(y) === nameOf(a.name)) : -1;
    if (at < 0) return undefined;
    const up = c.via >= 0 ? this.s.get(t.a[c.via]) : null, stop = this.add(out, { ...base, kind: 'given', event: c.at, call: c.parent, site: up ? up.id : 0, fn: c.fn, step: c.by, file: c.by >= 0 ? p.steps[c.by].file : c.file, line: up ? up.line : c.by >= 0 ? p.steps[c.by].line : c.line });
    if (!up || !c.own_ || !up.args) { stop.kind = 'library_called'; stop.lib = up ? up.name : ''; stop.made = true; if (up) stop.parts = [up.of, ...up.args.map(y => y[1])].filter(Boolean); return null; }
    if (/^\*\*/.test(params[at])) { const from = up.args.find(y => y[0] === this.d.keyText(k, c.at).replace(/^"|"$/g, '')); if (from) return this.source(from[1], c.at, c.parent, out, stop, true); return this.fromStar(c, up, params.map((y, i) => (i === at ? this.d.keyText(k, c.at).replace(/^"|"$/g, '') : y)), at, raw) || (stop.made = true, null); }
    const bound = params[0] === 'this' || (!!site.class_ && this.d.lang.self !== 'this' && this.isBound(c, up, params)), plain = up.args.filter(y => y[0] === '' || y[0] === '*'), i = at - (bound ? 1 : 0) + Number(k), star = plain.findIndex(y => y[0] === '*');
    if (plain[i] && (star < 0 || star > i)) return this.source(plain[i][1], c.at, c.parent, out, stop, true);
    if (star >= 0 && plain.length === star + 1) { const o = this.d.objectOf(this.valueOf(plain[star][1], c.at, c.parent) || 'u'), f = o && this.d.field(o, String(i - star), c.at); if (f && p.raw(f.val) === raw) return { object: o.id, key: f.key, e: c.at }; }
    stop.made = true;
    return null;
  }
  /** Which argument of the call fills parameter number k? The number of its place, 'self', 'default', or 0 if we do not know. */
  argumentOf(c, up, params, k) {
    const name = params[k], site = this.s.get(c.site), bound = params[0] === 'this' ? true : !!site.class_ && this.d.lang.self !== 'this' && !/^(cls)$/.test(params[0]) ? this.isBound(c, up, params) : params[0] === 'cls';
    if (k < 0 || /^(\*|\.\.\.)/.test(name)) return 0;
    if (bound && k === 0) return 'self';
    const word = up.args.find(a => a[0] === name);
    if (word) return word[1];
    const plain = up.args.filter(a => a[0] === '' || a[0] === '*'), i = site.places ? site.places[k] : k - (bound ? 1 : 0), star = plain.findIndex(a => a[0] === '*');
    if (star >= 0 && star <= i) return 0;
    if (i < plain.length) return plain[i][1];
    return up.args.some(a => a[0] === '**' || a[0] === '*') ? 0 : 'default';
  }
  /** A library function called ours: list.map(f), list.reduce(f, 0), f.call(obj, x). Where does the argument come from? undefined: we do not know */
  calledBack(c, up, site, k, raw, out, stop) {
    const { p, d } = this, e = c.at, call = c.parent, bound = (site.params || [])[0] === 'this' ? 1 : 0, i = site.places ? site.places[k] : k - bound, way = site.ways && site.ways[k];
    const go = (o, key) => { const f = o && d.field(o, String(key), e); if (!f) return undefined; if (way) return this.path(p.raw(f.val), way, e, raw, null) || undefined; return p.raw(f.val) === raw ? { object: o.id, key: f.key, e } : undefined; };
    if (up.name === 'call' && up.method) { const a = up.args[bound ? k : k + 1]; if (a && a[0] === '') { stop.fn = c.fn; return this.source(a[1], e, call, out, stop, true); } return undefined; }
    if (i < 0 || !up.args.length) return undefined;
    const from = up.name === 'from' ? up.args[0][1] : up.method ? up.of : 0, list = from ? d.objectOf(this.valueOf(from, e, call) || 'u') : null, round = (p.vias.get(c.via) || []).indexOf(c.id);
    if (!list) return undefined;
    stop.kind = 'taken'; stop.from = this.s.text(this.s.get(from));
    if (CALLS_BACK.test(up.name)) {
      if (list.kind === 'dict') return go(list, this.t.words[(d.fields(list, e, round + 1)[round] || {}).key]);
      if (i === 0) return go(list, /Last/.test(up.name) ? d.size(list, e) - 1 - round : round) || this.sameIn(list, e, raw, way);
      if (i === 1) { stop.kind = 'counts'; stop.made = true; return null; }
    }
    if (/^reduce(Right)?$/.test(up.name)) {
      const start = up.args[1], before = round > 0 ? p.calls[p.vias.get(c.via)[round - 1]] : null;
      if (i === 0 && before) { stop.kind = 'copied'; return this.returned(before, out, stop); }
      if (i === 0 && start) return this.source(start[1], e, call, out, stop, true);
      if (i < 2) { const at = i === 0 ? 0 : start ? round : round + 1; return go(list, /Right/.test(up.name) ? d.size(list, e) - 1 - at : at); }
    }
    if (/^(sort|toSorted)$/.test(up.name)) return this.sameIn(list, e, raw, way);
    stop.kind = 'library_called'; stop.lib = up.name;
    return undefined;
  }
  sameIn(list, e, raw, way) { if (way) return undefined; const all = this.d.fields(list, e, 2000).filter(f => this.p.raw(f.val) === raw); return all.length === 1 ? { object: list.id, key: all[0].key, e } : undefined; }
  isBound(c, up, params) { const given = up.args.filter(a => a[0] === '').length; return !(up.method && given === params.length && /^[A-Z]/.test(this.s.text(this.s.get(up.of)))); }      // Shop.add(shop, 3) is not bound, shop.add(3) is

  // ---------------------------------------------------------------- a field of an object, a place in a list, a key of a dictionary

  field({ object, key, e, soft }, out) {
    const { p, t } = this, x = p.objects.get(object), w = x && p.fieldAt(x, key, e);
    if (!w || w.val < 0) return null;
    const raw = p.raw(w.val), name = this.nameOf(x, key), base = { event: w.event, name, val: raw };
    if (x.kind === 'object') this.lastField = { name: t.words[key], since: w.event, until: e };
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
    const odd = before.length && this.d.lang.moved ? this.d.lang.moved(this, s, x, w) : null;
    if (odd) { stop.kind = 'setting'; stop.why = odd; stop.made = true; return null; }
    if (before.length === 1 && this.plain) { stop.kind = 'placed'; stop.made = true; stop.parts = s.method ? [s.of] : s.args.map(a => a[1]); return null; }
    if (before.length === 1) { stop.kind = 'moved'; return { object: x.id, key: before[0].key, e: w.cause }; }
    stop.made = true; stop.parts = s.args.map(a => a[1]);
    return null;
  }

  // The object was made with this content: [1, x, 3], {"a": x}, Point(1, 2), text.split()
  born(x, key, w, base, out, soft) {
    const { p } = this, b = this.bornIn(x), raw = p.raw(w.val), s = b.site;
    if (x.type === 'Arguments' && /^\d+$/.test(this.t.words[key])) {       // JavaScript: arguments[1] is what the caller gave
      const c = p.calls[p.callAt(x.born)], up = c && c.via >= 0 ? this.s.get(this.t.a[c.via]) : null, k = +this.t.words[key];
      if (up && up.args && up.args.every(a => a[0] === '')) {
        const stop = this.add(out, { ...base, name: `arguments[${k}]`, kind: 'given', call: c.parent, site: up.id, fn: c.fn, step: c.by, event: c.at, file: c.by >= 0 ? p.steps[c.by].file : c.file, line: up.line });
        const list = up.name === 'apply' && up.method && up.args[1] ? this.d.objectOf(this.valueOf(up.args[1][1], c.at, c.parent) || 'u') : null, f = list && this.d.field(list, String(k), c.at), a = up.args[up.name === 'call' && up.method ? k + 1 : k];
        if (list && f && p.raw(f.val) === raw) return { object: list.id, key: f.key, e: c.at };
        if (!list && a && this.valueOf(a[1], c.at, c.parent) === raw) return this.source(a[1], c.at, c.parent, out, stop, true);
        stop.made = true; return null;
      }
    }
    const rest = this.restOf(x, this.t.words[key], raw, base, out);
    if (rest !== undefined) return rest;
    if (!s) { this.add(out, { ...base, kind: 'made', made: true }); return null; }
    const call = b.call, k = this.t.words[key];
    if (s.kind === 'build') {
      if (s.sizes && this.d.lang.cells) { this.add(out, { ...base, name: '', kind: 'setting', why: this.d.lang.cells(base.name, raw, x.type), made: true, call, site: s.id, event: b.event, parts: s.sizes }); return null; }
      let from = 0;
      if (s.names) { const f = this.partOfObject(s, k, b, call, raw); if (f && f.object) { this.add(out, { ...base, kind: 'copied', call, site: s.id, event: b.event }); return f; } from = f; } else if (s.spread) { const f = this.partOfList(s, +k, b, call, raw); if (f && f.object) { this.add(out, { ...base, kind: 'copied', call, site: s.id, event: b.event }); return f; } from = f; } else if (s.keys) { s.keys.forEach((q, i) => { if (q && this.valueOf(q, b.event, call) === k) from = s.parts[i]; }); } else if (s.name !== 'set' && !s.parts.includes(0)) from = s.parts[+k];
      if (from && soft) return this.source(from, b.event, call, out, out[out.length - 1] || {});
      const stop = this.add(out, { ...base, kind: 'copied', call, site: from || s.id, event: b.event, made: !from });       // the line of this one thing, if the list has many lines
      if (from) return this.source(from, b.event, call, out, stop, true);
      stop.kind = 'made'; return null;
    }
    if (s.kind === 'call') {
      const mine = LISTS.has(x.kind) && /^(map|from)$/.test(s.name) ? this.p.vias.get(p.lastAt(s.id, b.event, call, [OP.c])) : null, one = mine && this.d.size(x, b.event) === mine.length ? p.calls[mine[+k]] : null;
      const odd = this.d.lang.born ? this.d.lang.born(this, s, k) : null;
      if (odd) { this.add(out, { ...base, name: '', kind: 'setting', why: odd, made: true, call, site: s.id, event: b.event }); return null; }
      const lib = LISTS.has(x.kind) && s.name === 'map' && s.method && !mine && s.args[0] ? this.d.objectOf(this.valueOf(s.of, b.event, call) || 'u') : null, f0 = lib && this.d.field(lib, k, b.event);      // words.map(Number)
      if (f0 && this.d.size(lib, b.event) === this.d.size(x, b.event)) { this.add(out, { ...base, name: '', kind: 'turned', lib: this.s.text(this.s.get(s.args[0][1])).slice(0, 30), call, site: s.id, event: b.event }); return { object: lib.id, key: f0.key, e: b.event }; }
      if (one && one.back && p.raw(one.back.val) === raw) return this.returned(one, out, this.add(out, { ...base, name: '', kind: 'copied', call, site: s.id, event: b.event }));
      const order = x.kind === 'object' ? x.order.indexOf(key) : -1, named = s.args.find(a => a[0] === k), a = named ? named[1] : order >= 0 && s.args[order] && s.args[order][0] === '' ? s.args[order][1] : 0;
      const stop = this.add(out, { ...base, name: '', kind: 'library_gave', lib: s.name, call, site: s.id, event: b.event, made: true, parts: s.args.map(q => q[1]) });
      if (a && this.valueOf(a, b.event, call) === raw) { stop.kind = 'given'; stop.fn = s.name; stop.made = false; return this.source(a, b.event, call, out, stop, true); }
      // sorted(x), list(x), x.copy(): the same value was in the other list
      for (const q of [...(s.method ? [s.of] : []), ...s.args.map(z => z[1])]) { const o = this.d.objectOf(this.valueOf(q, b.event, call) || 'u'), same = o && this.d.fields(o, b.event, 2000).filter(f => p.raw(f.val) === raw && (o.kind !== 'dict' || f.key === key)); if (same && same.length === 1 && this.plain && LISTS.has(o.kind) && same[0].key !== key) { stop.kind = 'placed'; stop.parts = [...(s.method ? [s.of] : []), ...s.args.map(z => z[1])]; return null; } if (same && same.length === 1) { stop.kind = 'moved'; stop.made = false; return { object: o.id, key: same[0].key, e: b.event }; } }
      return this.turned(s, stop, out);
    }
    const from = s.kind === 'comp' ? this.partOfComp(x, k, raw, b, s) : null;
    if (from) return this.source(from.site, from.event + 1, call, out, this.add(out, { ...base, kind: 'copied', call, site: s.id, event: b.event }));
    this.add(out, { ...base, kind: 'made', call, site: s.id, event: b.event, made: true, parts: s.kind === 'comp' ? s.lists.map(l => l[0]) : s.parts ? s.parts.filter(Boolean) : undefined });
    return null;
  }
  // { a: 1, b, ...other }: which part gave the field k? The last one wins
  partOfObject(s, k, b, call, raw) {
    for (let i = s.names.length - 1; i >= 0; i--) {
      const name = s.names[i], part = s.parts[i];
      if (name === '...') { const o = this.d.objectOf(this.valueOf(part, b.event, call) || 'u'), f = o && this.d.field(o, k, b.event); if (f && this.p.raw(f.val) === raw) return { object: o.id, key: f.key, e: b.event }; continue; }
      if (name === k || (name === null && s.keys[i] && this.d.keyText(this.valueOf(s.keys[i], b.event, call) || 'u', b.event).replace(/^"|"$/g, '') === k)) return part;
    }
    return 0;
  }
  // [a, ...list, b]
  partOfList(s, k, b, call, raw) {
    let at = 0, n = 0;
    for (const part of s.parts) {
      if (part) { if (at === k) return part; at++; continue; }
      const o = this.d.objectOf(this.valueOf(s.spread[n++], b.event, call) || 'u');
      if (!o || !LISTS.has(o.kind)) return 0;
      const size = this.d.size(o, b.event), f = k < at + size ? this.d.field(o, String(k - at), b.event) : null;
      if (f) return this.p.raw(f.val) === raw ? { object: o.id, key: f.key, e: b.event } : 0;
      at += size;
    }
    return 0;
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
    if (!TURNS.test(s.name) || this.plain) return null;
    const input = s.method && !(BY_VALUE.test(s.name) && s.args.length) ? s.of : s.args[0] && s.args[0][1], q = input && this.s.get(input), length = out.length;
    if (!q || q.kind === 'const') return null;
    const kind = stop.kind, next = this.source(input, stop.event + 1, stop.call, out, { kind: 'copied' }, true);
    if (next || out.length > length) { stop.kind = 'turned'; stop.made = false; return next; }
    stop.kind = kind;
    return null;
  }
  /** Which place in the source text made this object? */
  bornIn(x) {
    if (x.from) return x.from;
    const { p, t } = this, raw = 'o' + x.id, step = p.stepOf[x.born], call = p.callAt(x.born), maker = p.calls[call];
    if (maker && maker.via >= 0 && this.d.lang.maker.test(maker.fn) && maker.args[0] && p.raw(maker.args[0].val) === raw && maker.args[0].event < x.born + 400) return x.from = { site: this.s.get(t.a[maker.via]), event: maker.via, call: maker.parent, own: true };
    // name, *rest = line.split(): rest is made by Python itself, and the first thing that we see is the name that gets it
    for (let e = x.born; e < p.n && e < x.born + 200 && p.stepOf[e] <= step; e++) if (t.op[e] === OP.v && p.raw(t.val[e]) === raw) break; else if (t.op[e] === OP.w && p.raw(t.val[e]) === raw) return x.from = { site: null, put: this.s.get(t.a[e]), event: e, call, own: false };
    for (let e = x.born; e < p.n && e < x.born + 4000 && p.stepOf[e] <= step + 1; e++) if ((t.op[e] === OP.v || t.op[e] === OP.q || t.op[e] === OP.a) && p.raw(t.val[e]) === raw) { const s = this.s.get(t.a[e]); return x.from = { site: s && (s.kind === 'build' || s.kind === 'call' || s.kind === 'comp' || s.kind === 'math' || s.kind === 'item') ? s : null, event: e, call, own: !!s && s.kind === 'build' }; }
    // new int[2][3]: the inner arrays belong to the one that holds them
    for (let k = x.id - 1; k > 0 && k > x.id - 3000; k--) { const y = p.objects.get(k); if (y && LISTS.has(y.kind) && p.stepOf[y.born] === step && [...y.fields.values()].some(l => l[2] === y.born && p.raw(l[1]) === raw)) return x.from = { ...this.bornIn(y), inner: true }; }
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
    if (list && round !== undefined) {
      const x = inside(list, round, s.nth), f = !x && s.path && LISTS.has(list.kind) ? this.d.field(list, String(round), event) : null, way = f && this.path(p.raw(f.val), s.path, event, raw, null);
      if (x || way) return x || way;
      const g = list.kind === 'dict' && s.nth === 1 ? this.d.fields(list, event, round + 1)[round] : null;       // for (const [key, value] of map)
      if (g && p.raw(g.val) === raw) return { object: list.id, key: g.key, e: event };
    }
    const it = this.s.get(s.from);
    if (it.kind === 'call' && round !== undefined) {
      const arg = i => { const a = it.args[i]; return a ? this.d.objectOf(this.valueOf(a[1], event, call) || 'u') : null; };
      if (it.name === 'range') { stop.kind = 'counts'; stop.made = true; stop.parts = it.args.map(a => a[1]); return null; }
      if (it.name === 'enumerate') { if (s.nth === 0) { stop.kind = 'counts'; stop.made = true; return null; } const x = s.nth === 1 && inside(arg(0), round); if (x) return x; }
      if (it.name === 'zip') { const x = inside(arg(s.nth), round); if (x) return x; }
      if (it.name === 'reversed') { const o = arg(0), x = o && inside(o, this.d.size(o, event) - 1 - round, s.nth); if (x) return x; }
      if (it.name === 'items' || it.name === 'values' || it.name === 'entries') {
        const o = this.d.objectOf(this.valueOf(it.method && !it.args.length ? it.of : it.args[0] ? it.args[0][1] : 0, event, call) || 'u'), f = o && !LISTS.has(o.kind) ? this.d.fields(o, event, round + 1)[round] : null;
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
  changedDate(at, raw) {
    const { p, t } = this;
    for (let e = at - 1; e >= 0 && e > at - 200000; e--) if (t.op[e] === OP.c) { const s = this.s.get(t.a[e]); if (s.method && /^set[A-Z]/.test(s.name) && t.valueAt(e)[0] === 'r' && t.valueAt(e) !== raw) return { why: `${s.name}() changes the date itself here, and not a copy of it`, event: e, call: p.callAt(e), site: s.id, step: p.stepOf[e], file: this.s.pathOf(s), line: s.line, name: '' }; }
    return null;
  }
  /** The loop that gives this variable a new value in every round: for x in …, for (var i = 0; i < 3; i++) */
  counter(w, c) {
    const { p } = this, s = this.s.get(w.site);
    if (s.each) return p.loops.findLast(l => l.call === c.id && l.rounds[0] <= p.stepOf[w.event]);
    let q = s;
    while (q && q.kind !== 'branch' && !STATEMENTS.has(q.kind)) q = this.s.get(q.up);
    return q && q.kind === 'while' && q.name === 'for' ? p.loops.findLast(l => l.call === c.id && l.site === q.id) : null;
  }
  yielded(event, call) { const { p, t } = this; for (let e = event - 1; e > event - 60 && e >= 0; e--) if (t.op[e] === OP.y) { const c = p.callAt(e), s = this.s.get(t.a[e]); return p.calls[c].from === call || c !== call ? { call: c, event: e, site: (s.parts || [])[0], at: s.id } : null; } else if ((t.op[e] === OP.f || t.op[e] === OP.s) && p.stepOf[e] !== p.stepOf[event] && p.callAt(e) === call) return null; return null; }      // this step begins after the yield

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
        const c = p.owner(p.calls[call], s), last = c ? p.until(p.calls[call], s, at) : at, w = c && p.varAt(c, s.name, last);
        if (w && raw[0] === 'r' && p.raw(w.val)[0] === 'r' && p.raw(w.val) !== raw) {      // a date: day.setDate(5) changes the date itself, and all names for it see that
          const by = this.changedDate(at, raw);
          if (by) { made('setting', {}); const mine = passed ? out.pop() : stop; Object.assign(mine, { ...by, made: true }); if (passed) out.push(mine); return null; }
        }
        if (s.loop && w && p.raw(w.val) !== raw) return made('made', { parts: [] });
        if (s.scope === 'c') return this.ofComp(s, at, call, raw, out, stop) || (out.length && out[out.length - 1].made ? null : made(passed ? 'inside_list' : 'made', { parts: [] }));
        const loop = s.scope === 'f' && w && w.site > 0 ? this.counter(w, c) : null;
        if (loop && loop.last >= 0 && loop.rounds.length > 1 && !s.loop && p.stepOf[at] > loop.last && this.s.inside(p.calls[call].site, loop.site)) { this.add(out, { kind: 'late', event: at, call, site, name: s.name, val: raw, made: true }); return null; }
        return w ? { call: c.id, name: s.name, e: last } : null;
      }
      case 'attr': case 'item': {
        if (at < 0) return null;
        const o = t.on[at], x = o > 0 ? p.objects.get(o) : null;
        if (o < 0) { const m = p.modules.get(-1 - o); return m !== undefined ? { call: m, name: t.keyAt(at), e: at } : null; }
        if (x && x.kind !== 'other' && p.fieldAt(x, t.key[at], at) && p.raw(p.fieldAt(x, t.key[at], at).val) === raw) return { object: o, key: t.key[at], e: at };
        const k = x && s.kind === 'attr' ? this.shared(x, t.key[at], at) : null;
        if (k) return k;
        if (raw === 'U' && this.d.lang.missing) return this.missing(s, at, call, out, stop, passed);
        if (s.kind === 'attr' && /^(length|size)$/.test(s.name)) return made('library_gave', { lib: s.name, field: true, parts: [s.of] });
        return made('made', { parts: [s.of, s.key].filter(Boolean) });
      }
      case 'and': case 'or': { if (this.plain && /^[TF]$/.test(raw || '')) return made('made', { parts: s.parts });      // yes or no out of two parts: the person looks at both
        for (let i = s.parts.length - 1; i >= 0; i--) { const q = this.s.get(s.parts[i]), when = q.kind === 'const' ? -1 : p.lastAt(q.id, at, call, [OP.v, OP.a]); if ((q.kind === 'const' && q.value === raw) || (when >= 0 && p.raw(t.val[when]) === raw && p.stepOf[when] >= p.stepOf[at] - 50)) return this.source(q.id, at, call, out, stop, passed); } return made('made', { parts: s.parts }); }
      case 'choice': { if (s.name === 'switch') { const k = this.ofSwitch(s, at < 0 ? e : at + 1, call); return k ? this.source(k, at < 0 ? e : at + 1, call, out, stop, passed) : made('made', { parts: [s.test] }); } const y = p.lastAt(s.test, at + 1, call, [OP.t]); return this.source(s.parts[y >= 0 && t.valueAt(y) === '1' ? 0 : 1], at < 0 ? e : at + 1, call, out, stop, passed); }
      case 'walrus': return this.source(s.parts[0], e, call, out, stop, passed);
      case 'call': {
        const later = raw && this.d.objectOf(raw);
        if (later && later.type === 'Promise') return made('setting', { why: `${s.name}() gives only a promise here. The value comes later, and only "await" or .then() gets it` });
        const c = p.lastAt(site, e, call, [OP.c]), ids = c >= 0 ? p.vias.get(c) : undefined, own = c >= 0 && t.keyAt(c) === '1', id = ids && ids[own ? ids.length - 1 : 0],      // f(a.size): the property size ran first, f after it
          y = id === undefined ? null : p.calls[id];
        const get = at >= 0 && !y && this.d.lang.getter ? this.d.lang.getter(this, s, raw, at, call) : null;
        if (get && get.through) return this.source(get.through, at, call, out, stop, passed);
        if (get && get.site) { const q = this.s.get(get.site), next = this.add(out, { kind: 'chosen', lib: q.name, event: at, call, site: q.id, name: '', val: this.valueOf(q.id, at, call) }); if (stop) stop.made = false; return this.source(q.id, at, call, out, next); }
        if (get) return get;
        if (own && y && this.d.lang.maker.test(y.fn)) return made('made', { parts: s.args.map(a => a[1]), object: true });
        if (own && y && !y.yields) return this.returned(y, out, stop);
        if (own) return made('made', { parts: s.args.map(a => a[1]) });
        // max(a), min(a), d.get(k), a.pop(): the same thing was in the list before
        if (ids && /^reduce(Right)?$/.test(s.name)) return this.returned(p.calls[ids[ids.length - 1]], out, stop);
        const o = this.d.objectOf((s.method ? this.valueOf(s.of, e, call) : s.args[0] && this.valueOf(s.args[0][1], e, call)) || 'u');
        if (o && at >= 0 && /^(max|min|get|pop|popleft|heappop|next|choice|peek|shift|getOrDefault|remove|poll|find|findLast|at)$/.test(s.name)) { const named = /^(get|getOrDefault|at)$/.test(s.name) && s.args[0] ? this.under(o, this.valueOf(s.args[0][1], e, call), raw, c) : null; if (named) { stop.kind = stop.kind === 'copied' ? 'chosen' : stop.kind; stop.lib = s.name; return named; } const f = this.d.fields(o, c, 2000).filter(q => p.raw(q.val) === raw); if (f.length === 1) { stop.kind = stop.kind === 'copied' ? 'chosen' : stop.kind; stop.lib = s.name; return { object: o.id, key: f[0].key, e: c }; } }
        const no = c >= 0 && ((raw === 'U' && /^find(Last)?$/.test(s.name)) || (/^(filter|indexOf|lastIndexOf|findIndex)$/.test(s.name) && raw === 'i-1')) ? this.noMatch(s, c) : c >= 0 && this.d.lang.gave ? this.d.lang.gave(this, s, raw, c, call, at) : null;
        if (no) {
          const length = passed ? out.length + 1 : out.length;
          made('setting', { why: no.why, name: '' });
          if (no.more) { (passed ? out[out.length - 1] : stop).made = !no.line; if (no.line) this.add(out, { kind: 'setting', name: '', why: no.more, made: true, event: at, step: -1, file: this.s.pathOf(no.line), line: no.line.line }); return null; }
          const mine = passed ? out[out.length - 1] : stop, next = no.site ? this.source(no.site, no.event, no.call, out, {}, true) : null;
          if (next || out.length > length) mine.made = false;
          return next;
        }
        made('library_gave', { lib: s.name, parts: [...(s.method ? [s.of] : []), ...s.args.map(a => a[1])] });
        const mine = passed ? out[out.length - 1] : stop;
        return mine && mine.lib === s.name ? this.turned(s, { ...mine, event: at >= 0 ? at : e, set kind(v) { mine.kind = v; }, get kind() { return mine.kind; }, set made(v) { mine.made = v; } }, out) : null;
      }
      case 'await': { const h = at >= 0 ? this.hidden(at, call) : -1; if (h >= 0) return this.returned(p.calls[h], out, stop); const y = this.promised(s.parts[0], e, call); if (y) return this.returned(y, out, stop); const q = this.s.get(s.parts[0]), from = q && this.d.objectOf(this.valueOf(q.id, e, call) || 'u'); if (from && from.type === 'Promise') return made('library_gave', { lib: q.kind === 'call' ? q.name : this.s.text(q), parts: q.kind === 'call' ? [...(q.method ? [q.of] : []), ...q.args.map(a => a[1])] : [] }); return this.source(s.parts[0], e, call, out, stop, passed); }
      default: {
        const odd = at >= 0 && this.d.lang.odd ? this.d.lang.odd(this, s, raw, at, call) : null;
        if (odd) return made('setting', { ...odd, name: '' });
        made('made', { parts: (s.parts || (s.lists ? s.lists.map(l => l[0]) : [])).filter(Boolean) });
        const blame = at >= 0 && this.d.lang.blame && !this.plain ? this.d.lang.blame(this, s, raw, at, call) : 0, mine = passed ? out[out.length - 1] : stop, length = out.length;
        if (!blame) return null;
        mine.made = false; mine.again = true;
        const next = this.source(blame, at, call, out, {}, true);
        if (!next && out.length === length) mine.made = true;
        return next;
      }
    }
  }
  /** map.get(key), list.get(i): what stands under this key */
  under(o, key, raw, e) {
    if (!key) return null;
    const k = LISTS.has(o.kind) ? (key[0] === 'i' ? this.t.known.get(String(+key.slice(1) < 0 ? this.d.size(o, e) + +key.slice(1) : key.slice(1))) : undefined) : this.t.known.get(key), f = k === undefined ? null : this.p.fieldAt(o, k, e);
    return f && f.val >= 0 && this.p.raw(f.val) === raw ? { object: o.id, key: k, e } : null;
  }
  /** x = switch (…) { case 1 -> "a"; … }: the case that ran last gave the value */
  ofSwitch(s, e, call) {
    let best = 0, when = -1;
    for (const k of s.parts) { let q = this.s.get(k); while (q && !(q.kind === 'branch' && q.name === 'case')) q = this.s.get(q.up); const y = q ? this.p.lastAt(q.id, e, call, [OP.t]) : -1, own = this.p.lastAt(k, e, call, [OP.v, OP.a]); if (y > when || (y === when && y >= 0 && own > y)) { best = k; when = y; } }
    return when < 0 ? 0 : best;
  }
  /** users.find(u => u.id === id) found nothing: which value did not fit? { why, site, event, call } */
  noMatch(s, c, calls) {
    const { p, d } = this, name = `${s.name}()`, all = (calls || (p.vias.get(c) || []).map(id => p.calls[id])).filter(y => y.back && y.back.site);
    if (!all.length && /^(lastI|i)ndexOf$/.test(s.name) && s.method && s.args[0]) {      // "Cher".indexOf(" ")
      const call = p.callAt(c), of = this.valueOf(s.of, c + 400, call) || this.valueOf(s.of, c, call), what = this.valueOf(s.args[0][1], c + 400, call), x = d.objectOf(of || 'u');
      if (of && what && !(x && !d.size(x, c))) return { why: `${name} did not find ${d.text(what, c, '', 30)} in ${d.text(of, c, '', 40)}, so it gives -1`, site: this.s.get(s.of).kind === 'const' ? 0 : s.of, event: c + 400, call };
    }
    if (!all.length) return { why: `${name} had nothing to look at: ${this.s.text(this.s.get(s.method ? s.of : s.args[0][1]))} is empty` };
    const test = this.s.get(all[0].back.site), text = this.s.text(test), number = v => d.parse(v);
    if (test.kind === 'compare' && /^===?$/.test(test.name)) {
      for (const y of all) {
        const v = test.parts.map(k => this.valueOf(k, y.back.event, y.id));
        if (!v[0] || !v[1]) continue;
        const t = v.findIndex(q => q[0] === 's'), n = v.findIndex(q => /^[if]/.test(q));
        if (t >= 0 && n >= 0 && number(v[t]).plain.trim() === number(v[n]).text && test.name === '===') return { why: `${name} found nothing: ${number(v[0]).text} === ${number(v[1]).text} is never true, one is a number and the other one is a text`, site: this.s.get(test.parts[t]).kind === 'const' ? 0 : test.parts[t], event: y.back.event, call: y.id };
      }
    }
    const params = this.s.get(all[0].site).params || [], y = all[0], fixed = this.parts({ parts: [test.id], event: y.back.event, call: y.id }).find(q => !params.map(nameOf).includes(q.text.split(/[.[]/)[0]));       // the value that is the same in every round
    return { why: `${name} found nothing: ${text.length < 60 ? text : 'the check'} was never true`, ...(fixed ? { site: fixed.site, event: y.back.event, call: y.id } : {}) };
  }
  /** user.adress, and there is no such thing. In JavaScript this is no mistake: it gives undefined */
  missing(s, at, call, out, stop, passed) {
    const mine = passed ? this.add(out, { event: at, call, site: s.id, name: '' }) : stop;
    stop.made = false; mine.made = true;
    const more = this.d.lang.missing(this, mine, s, at, call);
    if (more) mine.made = false;
    if (more && more.stop) { this.add(out, more.stop); return null; }
    if (!more) return null;
    const length = out.length, next = this.source(more.site, more.event, more.call, out, {}, true);
    if (!next && out.length === length) mine.made = true;
    return next;
  }
  /** await load(3): the call of ours that made this promise */
  promised(site, e, call) {
    const o = this.d.objectOf(this.valueOf(site, e, call) || 'u'), b = o && o.type === 'Promise' ? this.bornIn(o) : null, c = b && b.site && b.site.kind === 'call' ? this.p.lastAt(b.site.id, b.event, b.call, [OP.c]) : -1, y = c >= 0 && this.t.keyAt(c) === '1' ? this.p.calls[(this.p.vias.get(c) || [])[0]] : null;
    return y && y.back ? y : null;
  }
  shared(x, key, e) { for (const k of this.p.objects.values()) if (k.kind === 'class' && k.type === x.type && this.p.fieldAt(k, key, e)) return { object: k.id, key, e }; return null; }      // Shop.count, read as self.count
  hidden(at, call) { const { t, p } = this; let e = at - 1; while (e >= 0 && (t.op[e] === OP.n || t.op[e] === OP.o || t.op[e] === OP.z || t.op[e] === OP.d || t.op[e] === OP.U)) e--; if (e < 0 || t.op[e] !== OP.l) return -1; const id = p.byRec.get(t.a[e]), c = p.calls[id]; return c && c.parent === call && c.ok ? id : -1; }
  returned(c, out, stop) {
    if (stop.kind === 'copied' || stop.kind === 'given' || stop.kind === 'put') { if (stop.kind === 'copied') { stop.kind = 'returned'; stop.fn = c.fn; } }
    if (!c.back || !c.back.site) { const s = this.add(out, { kind: 'nothing', event: c.end >= 0 ? c.end : c.at, call: c.id, name: '', fn: c.fn, val: this.d.lang.nothing === 'undefined' ? 'U' : 'n', made: true, parts: this.checksOfReturns(c), step: c.last, file: c.file, line: c.last >= 0 ? this.p.steps[c.last].line : c.line }); void s; return null; }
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
