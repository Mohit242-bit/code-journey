'use strict';
// Walks back through the recording: who wrote this value, and where did that value come from?
// Every answer is a list of stops. A stop is { event, kind, made, place? }.
//   kind  how the value got here: given, copied, returned, made, never, start, filled, library, outside, long_ago
//   made  true if the value was really made here, and not only passed on
const { KIND } = require('./recording');
const { variables, sizeOf, nameOf, typeOf, members } = require('./dwarf');
const { typeAt } = require('./values');
const { boxOf, wordOf } = require('./plus');
const source = require('./source');
const { LOAD, STORE, BLOCK, ENTER, LEAVE, PRINT, COPY, FROM } = KIND;

const MATH = /[-+*/%^~?|]|<<|>>|&\s*\w+\s*[-+*/]/;
const NOT_CALLS = new Set(['sizeof', 'if', 'return', 'while', 'for', 'switch']);

class Trail {
  constructor(journey) { this.j = journey; this.r = journey.rec; }

  callsOpenAt(i) {
    const out = [];
    for (let c = this.j.callOf[Math.min(i, this.r.n - 1)]; c >= 0; c = this.j.calls[c].parent) out.push(this.j.calls[c]);
    out.reverse();
    return out;
  }

  // What did the statement that ended at event i read? Newest first. With c: look in call c instead.
  reads(i, c) {
    const { callOf, calls } = this.j, { kind } = this.r, out = [];
    let line = 0, back = -1, q = i - 1;
    if (c === undefined) { c = callOf[i]; line = this.j.at(i).line; } else {
      let p = q;
      while (p >= 0 && !(callOf[p] === c && kind[p] === LOAD)) p--;
      line = p >= 0 ? this.j.at(p).line : 0;
    }
    let block = false;                                         // after a decision, a call on another line belongs to another statement
    while (q >= 0) {
      const k = kind[q];
      if (callOf[q] !== c || k === ENTER) {
        if (callOf[q] >= 0 && k === LEAVE && calls[callOf[q]].parent === c) { const id = callOf[q]; if (this.isAccess(calls[id])) { q = calls[id].at - 1; continue; } if (back < 0 && (!block || this.j.siteOf(calls[id]).line === line)) { back = id; out.push({ call: id }); } q = calls[id].at - 1; continue; }
        if (k === ENTER && callOf[q] === c) break;
        q--; continue;
      }
      if (k === BLOCK) block = true;
      if (k === STORE) break;
      if (k === LOAD) { if (this.j.at(q).line !== line) break; out.push({ event: q }); }
      q--;
    }
    return out;
  }

  // C++: a library function that only finds a place, like v[i] or *it, or that cleans up. It makes no value.
  isAccess(call) {
    if (call.own || call.leads || !this.j.isPlus(call)) return false;
    if (call.access === undefined) { const t = call.die && typeOf(call.die); call.access = !call.die || /~/.test(call.fn) || !t || t.tag === 'reference' || boxOf(t) === 'iterator'; }
    return call.access;
  }
  /** The container that a library function like size() works on: { addr, type, word }  word: the place in memory that tells how many things are in it. */
  boxOfCall(call) {
    const type = call.die && call.die.of, self = type && call.frame ? variables(call.die).find(v => v.name === 'this') : null;
    if (!self || !self.local || !boxOf(type)) return null;
    const { r } = this;
    for (let e = call.at + 1; e < Math.min(r.n, call.at + 30); e++) if (r.kind[e] === STORE && r.addr[e] === call.frame + self.die.frame) { const addr = r.number(e); return { addr, type, word: addr + wordOf(type) }; }
    return null;
  }

  /** Follow the value at address a back while it is only passed on. Gives the lines of the project only. */
  who(a, before) { return this.ours(this.follow(a, before)); }
  returned(id, w, size, value, inside = 0) { return this.ours(this.result(id, w, size, value, 0, inside)); }

  // C++: a value often goes through many small functions of the C++ library. For people this is one stop: "put in by push_back()".
  ours(stops) {
    const { j } = this, out = [];
    let same = null;
    for (const s of stops) {
      const p = s.place && s.place.line ? s.place : s.event >= 0 ? j.at(s.event) : null;
      if (!p || !p.line || p.own || j.files.has(p.file)) { out.push(s); same = null; continue; }
      const site = s.event >= 0 ? j.ownSite(s.event) : null;
      if (!site) { if (s.made) out.push({ ...s, kind: 'library_gave', name: '', place: undefined }); continue; }
      if (same && same.event === site.event) { same.made = same.made || !!s.made; continue; }
      out.push(same = { event: site.event, kind: 'inside', made: !!s.made, name: shortOf(site.lib), place: site.place });
    }
    return out;
  }

  follow(a, before, depth = 0) {
    if (depth > 300) return [];
    const { j, r } = this, w = j.lastWrite(a, before), block = j.blockAt(a, before);
    const maker = w < 0 || (block && w < block.at) || r.kind[w] !== LOAD ? this.maker(a, w, before) : null;
    if (maker) return [maker];
    if (block && w < block.at) return [{ event: block.at, kind: 'never', made: true, addr: a }];
    const v = j.variableAt(a, [...j.openElsewhere(before), ...this.callsOpenAt(before)]);
    if (v && v.call && !v.call.cut && w < v.call.at && !this.isParameter(v)) return [{ event: v.call.at, kind: 'never', made: true, name: v.name, addr: a, place: { file: v.call.file, line: this.declared(v) } }];
    if (v && v.call && !v.call.cut && w < v.call.at && this.isParameter(v)) {                                               // a big struct that was given by value
      const p = j.byValue(v.call.at).find(x => a >= x.to && a < x.to + x.size), site = j.siteOf(v.call);
      if (p && site.line) return [{ event: v.call.at, kind: 'given', made: !p.from, call: v.call.id, place: site }, ...(p.from ? this.follow(p.from + a - p.to, v.call.at, depth + 1) : [])];
    }
    if (w < 0) {
      const code = r.oldWriters.get(a);
      if (code) return [{ event: -1, kind: 'long_ago', made: true, place: j.place(code) }];
      if (v && v.die && !r.lost) return [{ event: -1, kind: 'start', made: true, name: v.name, addr: a, place: { file: j.dwarf.rows(v.die.unit)[0][1], line: v.die.line } }];
      return [];
    }
    if (r.kind[w] === LOAD) return this.givenBack(a, w) || [{ event: w, kind: 'unseen', made: true }];
    if (j.fills && j.fills.has(a) && j.fills.get(a).includes(w)) return [{ event: w, kind: 'filled', made: true, name: j.filledBy.get(w) }];
    if (!r.codes[r.where[w]]) return [{ event: w, kind: 'outside', made: true }];
    if (r.kind[w] === COPY) {
      let f = w - 1;                                           // where was it copied from? The event before says it. Another thread can be in between
      while (f > w - 50 && f >= 0 && r.thread[f] !== r.thread[w]) f--;
      if (f >= 0 && r.kind[f] === FROM && r.thread[f] === r.thread[w]) { const more = this.follow(r.addr[f] + a - r.addr[w], f, depth + 1); return [{ event: w, kind: 'copied', made: !more.length }, ...more]; }
      const p = j.at(w), c = source.callAt(p.file, p.line, j.places[r.where[w]].col);
      return [{ event: w, kind: 'library', made: true, lib: c && !j.isOwnFunction(c.name) ? c.name : null, set: !c, addr: a }];
    }
    const place = j.places[r.where[w]], call = j.callOf[w] >= 0 ? j.calls[j.callOf[w]] : null, value = r.big(w), size = r.size[w];
    if (!place.line || (call && !place.col)) return this.fromCaller(w, call, value, depth);

    if (call && !call.own) return this.inLibrary(w, a, size, value, depth);
    const here = j.at(w), left = x => x.event !== undefined && j.at(x.event).line === here.line && j.places[r.where[x.event]].col < place.col;      // in a->b = c, reading a is not where the value came from
    const parts = this.reads(w).filter(x => !left(x)), right = source.rightSide(here.file, here.line, place.col).replace(/\[[^[\]]*\]|->/g, ' ');
    let math = MATH.test(right.replace(/\([^()]*\)/g, ' ').replace(/\([^()]*\)/g, ' ').trim().replace(/^[*&-]+/, ''));
    if (/(\+\+|--|[-+*/%&|^]=)/.test(source.line(here.file, here.line).slice(Math.max(0, place.col - 1), place.col + 2))) math = true;
    const first = parts[0], library = this.libraryIn(right, call);
    if (first && first.call !== undefined && library) return [{ event: w, kind: 'library_gave', made: true, name: library }];                          // our function was only its helper (bsearch, qsort)
    if (first && first.call !== undefined && !math) {
      const way = this.result(first.call, w, size, value, depth + 1, a - r.addr[w]), f = j.calls[first.call], end = way.find(s => s.made) || way.at(-1);
      if (!f.own && !f.leads && (!end || (end.event >= f.at && end.event <= f.end))) return [{ event: w, kind: 'library_gave', made: true, name: shortOf(f) }];       // n = v.size(): made in the library
      return [{ event: w, kind: f.own ? 'returned' : 'copied', made: false, call: first.call }, ...way];
    }
    if (first && !math && r.big(first.event) === value) return [{ event: w, kind: 'copied', made: false }, ...this.follow(r.addr[first.event] + a - r.addr[w], first.event, depth + 1)];
    if (math && value === 0n && /[*/%&]|[-+|]=|\+\+|--/.test(source.line(here.file, here.line).slice(Math.max(0, place.col - 1)))) {      // 0 came out of a calculation: go on with the part that is 0
      for (const x of parts) {
        if (x.call !== undefined) { if (right.includes('*')) return [{ event: w, kind: 'made', made: false }, ...this.result(x.call, w, size, 0n, depth + 1)]; continue; }
        if (r.big(x.event) === 0n && j.at(x.event).line === here.line) { const more = this.follow(r.addr[x.event], x.event, depth + 1); return [{ event: w, kind: 'made', made: false }, ...(more.length ? more : [{ event: x.event, kind: 'made', made: true }])]; }
      }
    }
    return [{ event: w, kind: library && !parts.length ? 'library_gave' : 'made', made: true, name: library }];
  }
  // C++: a member that no constructor sets. The line of the constructor is the place where it is missing.
  maker(a, w, before) {
    const { j } = this;
    if (!j.hasPlus) return null;
    for (let q = this.lastCallBefore(before), n = 0; q >= 0 && n < 20000; q--, n++) {
      const c = j.calls[q];
      if (c.at < w) break;
      if (!c.own || !c.die || !c.die.of || c.die.short !== c.die.of.name || !c.frame) continue;
      const self = variables(c.die).find(v => v.name === 'this' && v.local), from = self ? this.storedIn(c, c.frame + self.die.frame) : 0;
      if (from && a >= from && a < from + sizeOf(c.die.of)) { const m = members(c.die.of).find(m => a >= from + (m.offset || 0) && a < from + (m.offset || 0) + sizeOf(typeOf(m))); return { event: c.at, kind: 'never', made: true, name: m ? m.name : '', maker: true, place: { file: c.file, line: c.line } }; }
    }
    return null;
  }
  // C++: a function gives back an object, and the compiler wrote its fixed value without telling us (return std::nullopt).
  // The function got the address where the object should go. So we know which function it was, and at which return it ended.
  givenBack(a, before) {
    const { j, r } = this;
    if (!j.hasPlus) return null;
    const me = j.calls[j.callOf[before]], own = me && me.own && me.die ? typeOf(me.die) : null;
    if (own && own.tag === 'struct' && me.last >= 0 && a < me.frame && a > me.frame - (1 << 20) && !j.variableAt(a, [me])) { const s = j.steps[this.lastReturn(me)]; return [{ event: s.event, kind: 'made', made: true, place: { file: s.file, line: s.line } }]; }        // a small object
    for (let q = this.lastCallBefore(before), n = 0; q >= 0 && n < 5000; q--, n++) {
      const c = j.calls[q], t = c.own && c.die ? typeOf(c.die) : null;
      if (!t || t.tag !== 'struct' || c.end < 0 || c.end > before || c.last < 0) continue;
      let hit = false;
      for (let e = c.at + 1; e < Math.min(r.n, c.at + 30) && !hit; e++) hit = r.kind[e] === STORE && r.size[e] === 8 && j.callOf[e] === c.id && !j.places[r.where[e]].col && a >= r.number(e) && a < r.number(e) + sizeOf(t);
      if (!hit) continue;
      const s = j.steps[this.lastReturn(c)];
      return [{ event: before, kind: 'returned', made: false, call: c.id }, { event: s.event, kind: 'made', made: true, place: { file: s.file, line: s.line } }];
    }
    return null;
  }
  lastReturn(c) { const { j } = this; for (let s = c.last; s >= c.first; s--) if (j.steps[s].call === c.id && /\breturn\b/.test(source.line(j.steps[s].file, j.steps[s].line))) return s; return c.last; }
  storedIn(c, at) { const { r } = this; for (let e = c.at + 1; e < Math.min(r.n, c.at + 30); e++) if (r.kind[e] === STORE && r.addr[e] === at) return r.number(e); return 0; }
  lastCallBefore(e) { const { calls } = this.j; let lo = 0, hi = calls.length; while (lo < hi) { const m = (lo + hi) >> 1; if (calls[m].at < e) lo = m + 1; else hi = m; } return lo - 1; }
  isMine(s) { const p = s.place && s.place.line ? s.place : s.event >= 0 ? this.j.at(s.event) : null; return !!p && !!p.line && (p.own || this.j.files.has(p.file)); }
  // A write inside the C++ library. We do not read its source text. We only ask: which of the values that it just read is the same one?
  inLibrary(w, a, size, value, depth) {
    const { j, r } = this, c = j.callOf[w], fits = e => Math.min(8, r.size[e]) >= Math.min(8, size) && BigInt.asUintN(8 * Math.min(8, size), r.big(e)) === value;
    for (let q = w - 1, n = 0; q > j.calls[c].at && n < 400; q--, n++) {
      if (r.thread[q] !== r.thread[w]) continue;
      if (j.callOf[q] === c && (r.kind[q] === STORE || r.kind[q] === BLOCK)) break;                       // that belongs to another statement
      if (j.callOf[q] === c && r.kind[q] === LOAD && fits(q)) return [{ event: w, kind: 'copied', made: false }, ...this.follow(r.addr[q] + a - r.addr[w], q, depth + 1)];
      if (r.kind[q] === LEAVE && j.callOf[q] !== c && j.callOf[q] >= 0) {
        const f = j.calls[j.callOf[q]], way = this.result(f.id, w, size, value, depth + 1, a - r.addr[w]), end = way.at(-1);
        if (end && !(end.kind === 'made' && end.made && !this.isMine(end))) return [{ event: w, kind: 'copied', made: false }, ...way];
        q = f.at;
      }
    }
    return [{ event: w, kind: 'made', made: true }];
  }
  isParameter(v) { return variables(v.call.die).some(x => x.parameter && x.name === v.name); }
  declared(v) { const d = variables(v.call.die).find(x => x.name === v.name && x.local && v.call.frame + x.die.frame === v.addr); return d ? d.die.line : v.call.line; }

  // The value is an argument: go to the line that called the function.
  fromCaller(w, call, value, depth) {
    const { j, r } = this, { callOf } = j;
    if (!call || call.parent < 0) return [{ event: w, kind: 'outside', made: true }];
    const near = this.reads(call.at, call.parent), up = near.filter(x => x.event !== undefined).map(x => x.event), site = up.length ? up[0] : call.at;
    const given = up.slice().reverse(), same = given.filter(x => r.big(x) === value);
    const from_ = j.siteOf(call), stop = { event: site, kind: 'given', made: !same.length, call: call.id, store: w, place: from_.line && from_.own ? from_ : undefined };
    if (!same.length) {                                        // f(g(x)): the value came straight out of another function
      const written = source.callAt(from_.file, from_.line, from_.col || 1), sure = written && written.name === shortOf(call);      // clean(); state(READY); the call of clean() stands in front, it gave nothing to state()
      const inner = sure && !written.args.join().includes('(') ? undefined : near.find(x => x.call !== undefined && !(j.calls[x.call].own && j.calls[x.call].die && !typeOf(j.calls[x.call].die))), size = r.size[w];
      if (inner && !MATH.test((source.callAt(from_.file, from_.line, 1) || { args: [] }).args.join(' '))) {
        const way = this.result(inner.call, call.at, size, value, depth + 1);
        if (way.length) return [{ ...stop, made: false }, ...way];
      }
      return [stop];
    }
    const stores = [];                                         // the arguments are stored one after the other at the start of the function
    for (let e = call.at; e < Math.min(r.n, call.at + 60); e++) if (r.kind[e] === STORE && callOf[e] === call.id && !j.places[r.where[e]].col) stores.push(e);
    const mine = given[stores.indexOf(w)], from = stores.length === given.length && same.includes(mine) ? mine : same[same.length - 1];
    return [stop, ...this.follow(r.addr[from], from, depth + 1)];
  }

  // The value came out of a function: go on at its last return.
  // inside: which byte of the value do we follow? A small struct is given back as one big value.
  result(id, w, size, value, depth = 0, inside = 0) {
    const { j, r } = this, { callOf, calls } = j, call = calls[id], end = call.end < 0 ? w : call.end;
    let q = end - 1, inner = -1;
    while (q > call.at && !(callOf[q] === id && (r.kind[q] === LOAD || r.kind[q] === BLOCK || r.kind[q] === STORE))) {
      if (r.kind[q] === LEAVE && callOf[q] >= 0 && calls[callOf[q]].parent === id && callOf[q] !== id) { inner = callOf[q]; break; }
      q--;
    }
    if (inner >= 0) {                                          // return f(x): the value came straight out of another function
      const site = j.siteOf(calls[inner]), text = site.line ? source.line(site.file, site.line) : '', math = MATH.test((/\breturn\b(.*)/.exec(text) || [, ''])[1].replace(/\([^()]*\)/g, ' ').replace(/\([^()]*\)/g, ' '));
      if (/\breturn\b/.test(text) && !math && depth < 300) return [{ event: calls[inner].at, kind: 'returned', made: false, call: inner, place: { file: site.file, line: site.line } }, ...this.result(inner, calls[inner].end, size, value, depth + 1)];
      q = calls[inner].at - 1;
      while (q > call.at && !(callOf[q] === id && (r.kind[q] === LOAD || r.kind[q] === BLOCK || r.kind[q] === STORE))) q--;
    }
    const mask = size < 8 ? (1n << BigInt(8 * size)) - 1n : ~0n;
    if (r.kind[q] === LOAD && (value === null || BigInt.asUintN(64, r.big(q) & mask) === value) && !this.returnsMath(q)) { const more = this.follow(r.addr[q] + inside, q, depth + 1); return more.length ? more : [{ event: q, kind: 'made', made: true }]; }
    if (value === 0n || value === null) {                      // for example: return n * fact(n - 1), and fact gave 0
      const at = j.at(q), kids = [];
      if (/\breturn\b.*\*/.test(source.line(at.file, at.line))) for (let c = id + 1; c < calls.length && calls[c].at < end; c++) if (calls[c].parent === id && calls[c].end >= 0) kids.push(c);
      if (kids.length) return [{ event: q, kind: 'made', made: false }, ...this.result(kids[kids.length - 1], w, size, value, depth + 1)];
    }
    return [{ event: q, kind: 'made', made: true }];
  }
  returnsMath(i) {
    const at = this.j.at(i), m = /\breturn\b(.*)/.exec(source.line(at.file, at.line));
    return !!m && /[-+*/%^~?|]|<<|>>/.test(m[1].replace(/->|\([^()]*\)|\[[^[\]]*\]/g, ' '));
  }
  // Does this text call a function that is not ours? Function pointers do not count.
  libraryIn(text, call) {
    const names = [...text.matchAll(/(\w+)\s*\(/g)].map(m => m[1]).filter(n => !NOT_CALLS.has(n));
    if (!names.length) return null;
    const locals = call && call.die ? variables(call.die) : [];
    return names.some(n => this.j.isOwnFunction(n) || locals.some(v => v.name === n) || !this.j.elf.hasFunction(n)) ? null : names[0];
  }

  // Which values does a line really use? First those, then the pointers that only lead to them.
  operands(events) {
    const { r } = this, byAddress = new Map();
    for (const e of events.slice().sort((a, b) => a - b)) byAddress.set(r.addr[e], e);
    const list = [...byAddress.values()].sort((a, b) => b - a);
    const leads = x => r.size[x] === 8 && r.number(x) && list.some(y => y !== x && r.addr[y] >= r.number(x) && r.addr[y] < r.number(x) + 65536);
    return [...list.filter(x => !leads(x)), ...list.filter(leads)];
  }

  // What was the value at event i made from? One step only.
  parts(i) {
    if (i < 0) return [];
    const { j, r } = this, at = j.at(i), out = new Map();
    let end = i;
    if (r.kind[i] === LOAD) {                                  // an argument that is calculated in the call: take everything that this line read until the call begins
      while (end + 1 < r.n && r.kind[end + 1] === LOAD && j.callOf[end + 1] === j.callOf[i] && j.at(end + 1).line === at.line) end++;
      end++;
    }
    const events = this.reads(end, end === i ? undefined : j.callOf[i]).filter(x => x.event !== undefined && j.at(x.event).line === at.line).map(x => x.event);
    for (const x of this.operands(events)) {
      if (this.isFile(x)) continue;                            // the file that we print to is never the reason
      const w = j.lastWrite(r.addr[x], x), old = r.oldWriters.get(r.addr[x]), place = w >= 0 ? this.placeOfWrite(w) : old ? j.place(old) : null;
      if (!place || !place.line || place.line === at.line) continue;
      const key = place.file + ':' + place.line;
      if (!out.has(key)) out.set(key, { event: w, kind: 'part', made: false, name: j.nameOf(x), place });
    }
    if (r.kind[i] !== LOAD || this.returnsMath(i)) for (const x of this.uses(r.kind[i] === LOAD && j.stepOf[i] >= 0 ? j.steps[j.stepOf[i]].event : i)) {        // return a.legs() + 3: the value came out of a function of ours
      const c = x.call !== undefined ? j.calls[x.call] : null, s = c && c.own && c.end >= 0 && c.end <= i + 200 && c.last >= 0 ? j.steps[this.lastReturn(c)] : null;
      if (s && !(s.line === at.line && s.file === at.file) && !out.has(s.file + ':' + s.line) && j.hasPlus) out.set(s.file + ':' + s.line, { event: s.event, kind: 'returned', made: false, call: c.id, place: { file: s.file, line: s.line } });
    }
    if (j.hasPlus) for (const x of this.reads(end, end === i ? undefined : j.callOf[i])) {        // n = v.size(): who changed v?
      const c = x.call !== undefined ? j.calls[x.call] : null, box = c && !c.own ? this.boxOfCall(c) : null;
      if (!box) continue;
      const stop = this.who(box.word, c.at).find(s => { const p = this.placeOfStop(s); return p && p.line && p.line !== at.line; }), place = stop && this.placeOfStop(stop);
      if (place && !out.has(place.file + ':' + place.line)) out.set(place.file + ':' + place.line, { ...stop, made: false, place });
    }
    return [...out.values()].slice(0, 4);
  }
  placeOfStop(s) { return s.place && s.place.line ? s.place : s.event >= 0 ? this.j.at(s.event) : null; }

  // Where was this written? An argument is "written" by the line that calls the function.
  placeOfWrite(w) {
    const { j, r } = this;
    if (!r.codes[r.where[w]]) return null;
    const p = j.places[r.where[w]], call = j.callOf[w] >= 0 ? j.calls[j.callOf[w]] : null;
    if (r.kind[w] === STORE && call && call.parent >= 0 && (!p.line || !p.col)) { const site = j.siteOf(call); if (site.line && site.own) return site; }
    return j.at(w);
  }

  // Everything that the statement at event i used: values that it read, and functions that it called.
  uses(i) {
    const { j, r } = this;
    if (i < 0) return [];
    if (r.kind[i] === STORE) return this.reads(i);
    const step = j.stepOf[i], out = [];
    if (step < 0) return [];
    const { call, line } = j.steps[step];
    for (const e of j.eventsOf(step)) if (r.kind[e] === LOAD) out.push({ event: e });
    for (let q = i, end = j.callEnd(call); q <= end; q++) {    // the calls in this line, up to the next step of the same function
      if (r.thread[q] !== r.thread[i]) continue;
      if (r.kind[q] === ENTER && j.calls[j.callOf[q]].parent === call) { const c = j.calls[j.callOf[q]]; if (j.siteOf(c).line === line && !this.isAccess(c)) out.push({ call: c.id }); if (c.end < 0) break; q = c.end; } else if (j.callOf[q] === call && j.stepOf[q] > step && j.steps[j.stepOf[q]].line !== line) break;
    }
    return out.reverse();
  }
  origin(use, before) { return use.call !== undefined ? this.returned(use.call, before, 8, null) : this.who(this.r.addr[use.event], use.event); }

  // Why was this line reached? The check around it. And if a value was set early and the function then ended early: the line where it ended.
  reason(i) {
    const { j, r } = this, out = this.decided(i);
    if (i < 0 || j.callAt(i) < 0) return out;
    const call = j.calls[j.callAt(i)], last = call.end >= 0 ? call.last : -1;
    if (r.kind[i] === STORE && last >= 0 && j.steps[last].line !== j.at(i).line) {
      let q = last;                                            // the last line with "return", before the end of the function
      while (q > call.first && !(j.steps[q].call === call.id && /\breturn\b/.test(source.line(j.steps[q].file, j.steps[q].line)))) q--;
      const s = j.steps[q];
      if (s.call === call.id && s.event > i && /\breturn\b/.test(source.line(s.file, s.line))) out.push({ event: s.event, kind: 'ended', made: false, place: { file: s.file, line: s.line } }, ...this.decided(s.event));
    }
    return out;
  }

  // Between the line that set a value (event d) and the line that used it (event u): was there a check around another line that sets it too?
  // Then the value could have changed there, but the check said no.
  couldChange(d, u, name) {
    const { j } = this, last = (/(\w+)(?:\[[^[\]]*\])*\s*$/.exec(name || '') || [])[1], id = j.callOf[u], out = [];
    if (!last || id < 0 || j.stepOf[u] < 0) return out;
    const sets = new RegExp(`(?:\\b${last}\\b(?:\\s*\\[[^\\]]*\\])*\\s*(?:[-+*/%&|^]|<<|>>)?=(?!=)|\\b${last}\\s*(?:\\+\\+|--)|(?:\\+\\+|--)\\s*${last}\\b)`), first = j.callOf[d] === id && j.stepOf[d] >= 0 ? j.stepOf[d] : j.calls[id].first, ran = new Set(), checks = new Map();
    for (let q = j.stepOf[u] - 1, n = 0; q > first && n < 5000; q--, n++) if (j.steps[q].call === id) { ran.add(j.steps[q].line); if (!checks.has(j.steps[q].line)) checks.set(j.steps[q].line, j.steps[q]); }
    if (j.hasPlus) this.grows = this.grows || new Map();
    const fills = j.hasPlus ? new RegExp(`\\b${last}\\s*(?:\\.|->)\\s*(?:push\\w*|insert\\w*|emplace\\w*|append|pop\\w*|erase|clear|resize|assign|reset)\\s*\\(`) : null;
    for (const [line, s] of checks) {
      const t = source.line(s.file, line);
      if (!/^\s*(?:}\s*)?(?:else\s+)?(?:if|while|for|switch)\b/.test(t)) continue;
      const deep = source.indent(t), body = [];
      let k = line + 1;
      if (fills && !ran.has(line) === false && fills.test(t) && !this.ranOn(s, line, fills)) body.push(line);          // if (x > limit) out.push_back(x); on one line
      for (; k < line + 60; k++) { const x = source.line(s.file, k); if (x.trim() && source.indent(x) <= deep && !/^\s*[{]/.test(x)) break; body.push(k); }
      if (body.some(q => (q === line || !ran.has(q)) && ((q !== line && sets.test(source.line(s.file, q))) || (fills && fills.test(source.line(s.file, q)))))) out.push({ event: s.event, kind: 'could', made: false, name: last, place: { file: s.file, line } });
    }
    return out;
  }
  // Was the function in this line ever called from this call? (if (x > limit) out.push_back(x);)
  ranOn(s, line, pattern) {
    const { j } = this, name = pattern;
    void name;
    for (const c of j.calls) if (c.parent === s.call && c.from) { const p = j.siteOf(c); if (p.line === line && /^(push|insert|emplace|append|pop|erase|clear|resize|assign|reset)/.test(shortOf(c))) return true; }
    return false;
  }
  /** A list was made at this event and stayed empty: which checks said no to filling it? */
  neverFilled(event) {
    const { j } = this, call = event >= 0 ? j.calls[j.callAt(event)] : null, at = event >= 0 ? j.at(event) : null;
    if (!call || !call.die || call.last < 0) return [];
    const v = variables(call.die).find(x => x.die.line === at.line && boxOf(x.type));
    return v ? this.couldChange(event, j.steps[call.last].event, v.name) : [];
  }
  isFile(event) { const t = typeAt(this.j, event); return !!t && t.tag === 'pointer' && /^(FILE|_IO_FILE)$/.test(nameOf(typeOf(t))); }

  // Follow everything further back, the nearest first. Gives at most `limit` new lines. `known` holds the lines that are already shown.
  further(from, known, limit = 10) {
    const { j, r } = this, out = [], queue = from.map(event => ({ event, far: 0 })), seen = new Set(), before = i => { const s = j.stepOf[i]; return s < 0 ? 'e' + i : 's' + s; };
    const add = (stop, name) => {
      const p = stop.place && stop.place.line ? stop.place : stop.event >= 0 ? j.at(stop.event) : null;
      const text = p ? source.line(p.file, p.line) : '';
      if (!p || !p.line || !j.files.has(p.file) || /^\s*[{}]\s*$/.test(text) || (stop.kind === 'outside' && /\bmain\s*\(\s*(void)?\s*\)/.test(text)) || /^\s*(struct|class)\b[^;()]*\{\s*$/.test(text)) return;
      const key = p.file + ':' + p.line;
      if (!known.has(key) && out.length < limit) { known.add(key); out.push({ ...stop, name: stop.name || name, place: { file: p.file, line: p.line } }); }
    };
    for (let n = 0; queue.length && out.length < limit && n < 400; n++) {
      let best = 0;
      for (let q = 1; q < queue.length; q++) if (queue[q].far < queue[best].far) best = q;
      const x = queue.splice(best, 1)[0];
      if (x.event < 0 || seen.has(before(x.event))) continue;
      seen.add(before(x.event));
      const uses = this.uses(x.event), loads = this.operands(uses.filter(u => u.event !== undefined && !this.isFile(u.event)).map(u => u.event));
      for (const u of [...uses.filter(u => u.call !== undefined), ...loads.map(event => ({ event }))]) {
        const way = this.origin(u, x.event), end = way.find(s => s.made) || way.at(-1), pointer = u.event !== undefined && r.size[u.event] === 8 && r.number(u.event) > 4294967296;
        if (pointer && /^(never|library_gave|start)$/.test(end ? end.kind : 'never')) continue;                             // where the memory comes from says nothing about a wrong value in it
        for (const s of way) add(s, u.event !== undefined ? j.nameOf(u.event) : undefined);
        for (const s of way) if (s.event >= 0 && (s === end || s.kind === 'made')) queue.push({ event: s.event, far: x.far + (pointer ? 2 : 1) });
        if (u.event !== undefined && way.length) for (const c of this.couldChange(way[0].event, u.event, j.nameOf(u.event))) { add(c); queue.push({ event: c.event, far: x.far + 1.5 }); }
      }
      const at = j.at(x.event), checks = this.decided(x.event);
      for (const k of this.guards(at.file, at.line).slice(0, 3)) if (!checks.some(d => d.place.line === k)) { const event = this.lastEventOn(j.callAt(x.event), at.file, k, x.event); if (event >= 0) checks.push({ event, kind: 'decided', made: false, place: { file: at.file, line: k } }); }
      checks.forEach((d, q) => { add(d); if (d.event >= 0) queue.push({ event: d.event, far: x.far + 1.5 + q }); });
    }
    return out;
  }

  // Which check or loop decided that this line runs?
  decided(i) {
    if (i < 0) return [];
    const { j } = this, at = j.at(i), text = source.line(at.file, at.line), out = [];
    let mine = source.indent(text), label = false;
    for (let k = at.line - 1; k > Math.max(0, at.line - 80); k--) {
      const t = source.line(at.file, k), d = source.indent(t);
      if (/^\s*(case\b.*:|default\s*:)/.test(t) && d <= mine) { label = true; mine = d; continue; }                    // the switch is above, often with the same indentation
      if (label && d <= mine && /^\s*switch\b/.test(t)) { out.push(k); break; }
      if (label && d === mine) continue;
      if (!t.trim() || d >= mine || /^\s*[{}#]/.test(t) && !/^\s*}\s*else/.test(t)) continue;
      if (/^\s*(?:}\s*)?(?:else\s+)?(?:if|while|for|switch|else)\b/.test(t)) { out.push(k); break; }
      if (!d) break;
      mine = d;
    }
    if (!out.length) { const g = this.guards(at.file, at.line)[0]; if (g) out.push(g); }
    if (!out.length) {
      const done = j.loops.filter(l => l.call === j.callAt(i) && j.steps[l.rounds[l.rounds.length - 1]].event < i && l.line !== at.line);
      if (done.length) out.push(done[done.length - 1].line);
    }
    return out.map(k => ({ event: this.lastEventOn(j.callAt(i), at.file, k, i), kind: 'decided', made: false, place: { file: at.file, line: k } }));
  }
  // Checks above this line that could have left the function or the round before we came here: if (x) return;
  guards(file, line) {
    const out = [], mine = source.indent(source.line(file, line));
    for (let k = line - 1; k > Math.max(0, line - 60); k--) {
      const t = source.line(file, k), d = source.indent(t);
      if (!t.trim() || /^\s*(#|\w+:\s*$)/.test(t)) continue;
      if (d < mine || /^[}{]?\s*$/.test(t) && !d) break;
      if (d > mine || !/^\s*(?:}\s*else\s+)?if\b/.test(t)) continue;
      let body = t;
      for (let q = k + 1; q < line && (source.indent(source.line(file, q)) > d || !source.line(file, q).trim()); q++) body += source.line(file, q);
      if (/\b(return|continue|break|goto|exit)\b/.test(body)) out.push(k);
    }
    return out;
  }
  lastEventOn(call, file, line, before) {
    const { j } = this;
    for (let s = j.stepOf[before] >= 0 ? j.stepOf[before] : j.steps.length - 1; s >= 0 && s >= (call >= 0 ? j.calls[call].first : 0); s--) if (j.steps[s].call === call && j.steps[s].line === line && j.steps[s].file === file) return j.steps[s].event;
    return -1;
  }

  // Does this address belong to the program itself, and not to the C library?
  isOurs(a) {
    const { j, r } = this;
    if (j.elf.inside(a - r.base)) return true;
    const b = j.blockAt(a);
    if (b) return b.place.own;
    return j.calls.some(c => c.frame && a <= c.frame && a > c.frame - (1 << 20));
  }
}

// The name of a library function as people write it: vector::push_back -> push_back
function shortOf(call) {
  const t = call.fn || '', op = /operator\s*(new|delete|\W{1,3})/.exec(t.slice(Math.max(0, t.lastIndexOf('operator'))));
  if (op) return 'operator' + op[1];
  let out = '', depth = 0;
  for (const c of t) { if (c === '<') depth++; if (!depth) out += c; if (c === '>') depth--; }
  return out.trim().replace(/^.*::/, '');
}

module.exports = { Trail, PRINT, sizeOf, shortOf };
