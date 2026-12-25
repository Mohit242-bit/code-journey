'use strict';
// "This is wrong. Why?" for C and C++. The questions are the same as in engine/tape/why.js, and engine/tape/why-words.js makes the sentences for both.
// But here every letter has its own place in the memory. So we do not compare texts: we ask the recording who wrote exactly this letter, and go back from there.
// Where a line made something new, we show what it used, and the person says which of these is wrong. If all of them are right, the line itself is wrong: found.
const { KIND } = require('./recording');
const { variables, typeOf, sizeOf, members, isChar, typeInside, lengths } = require('./dwarf');
const { Picture, quote } = require('./picture');
const { boxOf, contents, textOf: textOfBox, wordOf, LISTS, inStd, itemOf } = require('./plus');
const { short } = require('./story');
const { shortOf } = require('./trail');
const { notRun } = require('./not-run');
const { segments } = require('./format');
const syntax = require('./syntax');
const source = require('./source');
const words = require('./words');
const { LOAD, STORE, COPY, PRINT, BLOCK } = KIND;
const { inside } = syntax;

const ALONE = 200;                                             // so many steps back without a question at most
const FAR = 100000;                                            // so many events or steps we look back at most
const LEAVES = /\b(return|break|continue|goto|throw|exit|_exit|abort|errx?|verrx?|longjmp|siglongjmp)\b/g;      // words that leave a loop, a function or the program
const WRITES = { puts: 0, fputs: 0, perror: 0, fwrite: 0, write: 1, puts_unlocked: 0, fputs_unlocked: 0, fwrite_unlocked: 0 };      // the argument that holds the text
const LETTER = /^(putchar|putc|fputc)(_unlocked)?$/;
const FILLS = /\b(?:(?:mem|str|stp|wcs)\w*(?:cpy|cat|move|set)|v?sn?printf|f?gets|fread|read|recv\w*|\w*scanf|getline|strto\w+)\s*\([^;]*$/;
const PATH = new RegExp('^[*&(\\s]*' + source.PATH + '\\)*$');
const STREAMS = /^(?:std\s*::\s*\w+|cout|cerr|clog|cin|wcout|endl|boolalpha|stdout|stderr|stdin)$/;      // names of the library, they hold no value of the program
/** Does this text calculate or compare? Then its value is new, and not a copy */
const isMath = t => { let s = t.replace(/->/g, '.'); for (let old = ''; old !== s;) { old = s; s = s.replace(/\([^()]*\)|\[[^[\]]*\]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, ' '); } return !/[?]/.test(s) && /[\w)\s]\s*(?:&&|\|\||[-+*/%^|<>]|&|==|!=)\s*[\w(!-]/.test(s.trim().replace(/^[*&\s-]+/, '')); };
/** a[b[i]].c -> a[0].c: only the type is interesting */
const flat = t => { let out = '', deep = 0; for (const c of t) { if (c === ']') { deep--; if (!deep) out += '0'; } if (!deep) out += c; if (c === '[') deep++; } return out; };
const LOOPS = new Set(['for', 'while', 'do']);

/** All that was printed: { text, at: [begin of every piece], events } */
function printed(view) {
  if (view.printed_) return view.printed_;
  const { j } = view, at = [], events = [];
  let text = '';
  for (const e of j.prints) { at.push(text.length); events.push(e); text += j.rec.text(e); }
  return view.printed_ = { text, at, events };
}
const isForeign = t => !!t && t.tag === 'struct' && (!boxOf(t) || boxOf(t) === 'closed') && inStd(t);
const isText = t => !!t && (boxOf(t) === 'string' || boxOf(t) === 'view' || ((t.tag === 'pointer' || t.tag === 'array') && isChar(typeOf(t))));

class Why {
  /** @param {import('./view').View} view */
  constructor(view) { this.v = view; this.j = view.j; this.r = view.j.rec; this.story = view.story; this.t = view.trail; this.known = new Map(); this.places = []; this.on = new Map(); }

  // ---------------------------------------------------------------- where is it in the text?

  /** The place of an event in the text of its file, or -1 */
  pos(e) {
    const w = this.r.where[e];
    if (this.places[w] === undefined) { const p = this.j.places[w]; this.places[w] = p && p.own && p.line && p.col ? syntax.position(p.file, p.line, p.col) : -1; }
    return this.places[w];
  }
  /** The function of ours around a call: functions of a library have no text */
  ours(id) { while (id >= 0 && !this.j.calls[id].own) id = this.j.calls[id].parent; return id; }
  body(call) { const c = this.j.calls[call]; return c && c.own && c.file && c.line ? syntax.bodyOf(c.file, c.line) : null; }
  siteOf(c) { const p = this.j.siteOf(c); return p.own && p.line && p.col ? syntax.position(p.file, p.line, p.col) : -1; }
  /** The step of this call that was open at event e */
  stepAt(call, e) {
    const { steps, calls } = this.j;
    let lo = 0, hi = steps.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (steps[m].event <= e) lo = m + 1; else hi = m; }
    let n = lo - 1;
    for (let k = 0; n >= 0 && steps[n].call !== call && k < FAR; k++) { let up = n; while (up >= 0 && steps[up].call !== call) up = calls[steps[up].call].by; if (up >= 0) return up; n--; }      // another thread can be in between
    return n;
  }
  /** One place in the program: { call, until, pos, step }. until: the last event that belongs to it */
  spot(call, until, pos, step = -1) { return { call, until, pos, step: step >= 0 ? step : call >= 0 ? this.stepAt(call, until) : -1 }; }
  /** Where did a stop of the trail happen? */
  here(stop) {
    const { j, r } = this, { calls } = j;
    if (stop.spot) return stop.spot;
    if (stop.step >= 0) return this.spot(j.steps[stop.step].call, stop.event >= 0 ? stop.event : j.endOf(stop.step), this.story.positionOf(stop.step), stop.step);
    if (stop.kind === 'given' && calls[stop.call]) { const c = calls[stop.call]; return this.spot(this.ours(c.parent), c.at, this.siteOf(c), c.by); }
    if (stop.event < 0) return { call: -1, until: -1, pos: -1, step: -1, place: stop.place };
    const own = this.ours(j.callOf[stop.event]), lib = own >= 0 && j.callOf[stop.event] !== own ? j.ownSite(stop.event) : null;
    if (stop.kind === 'never' && stop.place && own >= 0) { const { file, line } = stop.place; return { ...this.spot(own, stop.event, syntax.position(file, line, 1 + source.indent(source.line(file, line)))), step: this.firstOn(own, line), place: stop.place }; }
    if (lib) return this.spot(lib.call.id, lib.lib.end >= 0 ? lib.lib.end : r.n - 1, syntax.position(lib.place.file, lib.place.line, lib.place.col), this.stepAt(lib.call.id, lib.lib.at));
    if (own < 0) return { call: -1, until: -1, pos: -1, step: -1, place: stop.place };
    return this.spot(own, stop.event, this.pos(stop.event), j.stepOf[stop.event] >= 0 && j.steps[j.stepOf[stop.event]].call === own ? j.stepOf[stop.event] : -1);
  }
  firstOn(call, line) { const { steps, calls } = this.j; for (let n = calls[call].first, k = 0; n >= 0 && k < FAR; n = this.story.next[n], k++) if (steps[n].line === line) return n; return Math.max(0, calls[call].first); }
  piece(h) { const body = h.pos >= 0 ? this.body(h.call) : null; return body && h.pos >= body.from && h.pos < body.end ? { body, ...syntax.pieceAt(body, h.pos) } : null; }
  /** Plain data about a place, for the screen */
  place(h) {
    const { j, story, v } = this, c = j.calls[h.call], q = this.piece(h), step = h.step >= 0 ? j.steps[h.step] : null, file = c ? c.file : h.place ? h.place.file : '';
    let line = step ? step.line : 0, to;
    if (h.place && h.place.line) line = h.place.line; else if (q) { line = syntax.lineOf(file, q.head ? q.head.head[0] : q.from); to = syntax.lineOf(file, Math.max(q.from, (q.head ? q.head.head[1] : q.end) - 1)); }
    return { step: h.step, call: h.call, fn: c ? c.fn : '', file: v.short(file), line, to: to || line, text: source.line(file, line).trim(), loops: step ? story.loopsAt(h.step).slice(0, 2).map(l => ({ line: v.lineOfLoop(l), round: c.cut ? 0 : story.roundOf(l, h.step) + 1 })) : [] };
  }
  at(n) {
    const { j } = this, next = this.story.next[n], until = Math.max(j.endOf(n), (next >= 0 ? j.steps[next].event : j.callEnd(j.steps[n].call)) - 1), h = this.spot(j.steps[n].call, Math.min(until, this.r.n - 1), this.story.positionOf(n), n), q = this.piece(h);
    let last = -1;
    if (q) for (const e of j.eventsOf(n)) {                    // if (a > b) b = a;   two statements in one line: only the events of the first one
      const p = j.callOf[e] === h.call ? this.pos(e) : -1;
      if (p >= q.from && p < q.end) last = e; else if (p >= 0 && last >= 0 && this.r.kind[e] !== BLOCK) { h.until = last; break; }
    }
    return h;
  }

  // ---------------------------------------------------------------- what did a piece of a line use?

  /** Everything that the text [from, end) read and called until event e. only: just this part of it, for example one argument */
  usesIn(call, from, end, e, only = null, without = -1) {
    const { j, r } = this, { calls } = j, c = calls[call], seen = new Set(), loads = [], made = [], mine = p => !only || inside(only, p);
    for (let q = Math.min(e, r.n - 1), k = 0; q > c.at && k < FAR; q--, k++) {
      if (r.thread[q] !== c.thread) continue;
      let d = j.callOf[q];
      if (d !== call) {
        while (d >= 0 && calls[d].parent !== call) d = calls[d].parent;
        if (d < 0) continue;
        const p = this.siteOf(calls[d]);
        if (p >= 0 && !(p >= from && p < end)) break;
        if (p >= 0 && mine(p)) made.push(d);
        q = calls[d].at;
        continue;
      }
      const p = this.pos(q), kind = r.kind[q];
      if (p < 0) continue;
      if (!(p >= from && p < end)) { if (kind === LOAD || kind === STORE || kind === COPY) break; continue; }
      if (kind === LOAD || kind === STORE) { if (seen.has(r.where[q])) break; seen.add(r.where[q]); }          // the same place again: that was the round before
      if (kind === LOAD && mine(p)) loads.push(q);
    }
    const all = this.t.operands(loads.filter(x => !this.t.isFile(x) || !r.number(x))), leads = x => r.size[x] === 8 && r.number(x) > 4096 && all.some(y => y !== x && r.addr[y] >= r.number(x) && r.addr[y] < r.number(x) + 65536);
    const values = all.map(event => ({ name: this.nameOf(event, call), event, call, pos: this.pos(event), leads: leads(event) })), kids = made.filter(id => id !== without && calls[id].end >= 0 && calls[id].own && calls[id].die && typeOf(calls[id].die)).map(id => ({ ...this.nameOfCall(id, call, from, end), made: id, call, pos: this.siteOf(calls[id]) }));
    for (const v of values) v.by = v.leads ? [] : values.filter(u => u.leads && r.addr[v.event] >= r.number(u.event) && r.addr[v.event] < r.number(u.event) + 65536);
    for (const v of values) if (v.name.includes('[')) v.by = [...v.by, ...values.filter(u => u !== v && !v.by.includes(u) && u.pos > v.pos && u.pos < v.pos + v.name.length && v.name.includes(u.name))];      // table[state]: the state can be the wrong one
    const args = kids.map(u => u.range).filter(Boolean), free = u => !kids.some(k => k.name === u.name) && !args.some(a => inside(a, u.pos));      // f(x): x is a part of f(x), and inside of f() we come to it
    const out = [...values.filter(u => !u.leads && free(u)), ...kids.filter(u => !args.some(a => a !== u.range && inside(a, u.pos)))].sort((a, b) => a.pos - b.pos).concat(values.filter(u => u.leads && free(u))), names = new Set();
    const p = this.body(call), macro = u => u.event !== undefined && /^[A-Za-z_]\w*$/.test(u.name) && !!p && !this.j.typeOfName(this.j.calls[call], u.name) && p.p.text.startsWith(u.name, u.pos) && /^\s*\(/.test(p.p.text.slice(u.pos + u.name.length, u.pos + u.name.length + 5));      // isalpha(c): the value came out of a table of the library
    return out.filter(u => u.name && !macro(u) && !STREAMS.test(u.name) && !names.has(u.name) && names.add(u.name));
  }
  nameOf(event, call) {
    const name = this.j.nameOf(event).replace(/\s+/g, ' ').trim(), whole = this.j.calls[call].plus && PATH.test(name) ? this.j.typeOfName(this.j.calls[call], name) : null;
    if (whole && whole.tag === 'struct' && !this.j.variableAt(this.r.addr[event], [this.j.calls[call]])) {                     // q.top(): the value came out of q, it is not q
      const p = this.pos(event), body = this.body(call), text = p >= 0 && body ? body.p.text : '', m = /^[\w.>\s[\]-]*?\.\s*\w+\s*\(/.exec(text.slice(p, p + 200));
      const only = /^\w+\s*\(/.exec(text.slice(p, p + 100));
      if (only) return short(`${name}.${body.p.raw.slice(p, syntax.close(text, p + only[0].length - 1)).replace(/\s+/g, ' ')}`, 70);
      if (m) return short(body.p.raw.slice(p, syntax.close(text, p + m[0].length - 1)).replace(/\s+/g, ' '), 70);
    }
    const table = /^\w+$/.test(name) ? this.j.typeOfName(this.j.calls[call], name) : null;
    if (table && table.tag === 'array') {                      // table[state[depth]][value]: one value of the table
      const p = this.pos(event), body = this.body(call), text = p >= 0 && body ? body.p.text : '';
      if (text.startsWith(name, p)) { let end = p + name.length; for (let m; (m = /^\s*(?=\[)/.exec(text.slice(end, end + 20))); ) end = syntax.close(text, end + m[0].length); return short(body.p.raw.slice(p, end).replace(/\s+/g, ' '), 70); }
    }
    if (name && !/^return$/.test(name)) return name;
    const p = this.pos(event), body = this.body(call);
    if (p < 0 || !body) return name;
    const cast = new RegExp('^[*&\\s]*\\(\\s*(?:const\\s+|struct\\s+|unsigned\\s+)*\\w+[\\s*]*\\*\\s*(?:const\\s*)?\\)\\s*' + source.PATH).exec(body.p.raw.slice(p, p + 200));      // *(const struct entry **)b
    if (cast) return cast[0].replace(/\s+/g, ' ').trim();
    const m = new RegExp('^[*&(\\s]*' + source.PATH + '\\)*').exec(body.p.raw.slice(p, p + 200));
    return m ? m[0].replace(/\s+/g, ' ').trim() : name;
  }
  nameOfCall(id, call, from, end) {
    const { j } = this, c = j.calls[id], body = this.body(call), p = this.siteOf(c), all = body ? syntax.callsIn(body.p, from, end, shortOf(c)) : [], x = all.find(y => y.from === p) || all[0];
    const m = x ? /(?:[A-Za-z_]\w*(?:\[[^[\]]*\])*\s*(?:\.|->|::)\s*)+$/.exec(body.p.raw.slice(Math.max(from, x.from - 200), x.from)) : null;      // team.best(): the thing in front belongs to the name
    return x ? { name: short(body.p.raw.slice(x.from - (m ? m[0].length : 0), x.end).replace(/\s+/g, ' '), 70), range: x.args.length ? [x.args[0][0], x.end] : null } : { name: `${c.fn}()`, range: null };
  }
  /** C++: the lists, texts and maps that a line names */
  boxes(h) {
    const { j } = this;
    if (h.step < 0 || !j.calls[h.call].plus) return [];
    const n = this.story.startOf(h.step), e = j.steps[n].event;
    return [...this.story.boxes(n, new Picture(j, n, true)).values()].filter(x => x.kind !== 'unset' && x.kind !== 'unknown').map(x => ({ name: x.name, addr: x.addr, type: x.type, e, call: h.call }));
  }
  /** The values of a piece of a line, and the lists, texts and streams that stand in it */
  withBoxes(list, h, q, range) {
    const { p } = q.body, text = p.raw.slice(...range).replace(/\s/g, ''), boxes = this.boxes(h).filter(u => text.includes(u.name)), names = new Set(boxes.map(b => b.name));
    if (h.step >= 0 && this.j.calls[h.call].plus) {            // std::getline(in, line): in is an object of the library
      const picture = Picture.atEvent(this.j, h.until, h.call);
      for (const [a, b] of [...syntax.callsIn(p, ...range).flatMap(c => c.args), ...[...p.text.slice(...range).matchAll(/[A-Za-z_]\w*(?=\s*(?:\.|<<|>>))/g)].map(m => [range[0] + m.index, range[0] + m.index + m[0].length])]) {
        const name = p.raw.slice(a, b), x = /^\w+$/.test(name) && !names.has(name) && !STREAMS.test(name) ? picture.look(name) : null;
        if (x && isForeign(x.type)) { names.add(name); boxes.push({ name, addr: x.addr, type: x.type, e: h.until, call: h.call }); }
      }
    }
    return [...list.filter(u => !names.has(u.name)), ...boxes];
  }
  /** Everything that a stop used */
  usesOf(stop, h = this.here(stop)) {
    const { j, r } = this, q = this.piece(h);
    if (!q || /^(never|start|outside|long_ago)$/.test(stop.kind)) return [];
    let only = null, { from, end } = q;
    if (stop.kind === 'given') {                               // one argument of the call
      const c = j.calls[stop.call], all = c.die ? variables(c.die).filter(v => v.parameter && v.name !== 'this') : [], k = stop.store === undefined ? -1 : all.findIndex(v => v.local && c.frame + v.die.frame === r.addr[stop.store]);
      const calls = syntax.callsIn(q.body.p, from, end, shortOf(c)), x = calls.find(y => y.from === h.pos) || calls[0];
      if (x && k >= 0 && x.args[k]) only = x.args[k];
    } else if (stop.event >= 0 && r.kind[stop.event] === STORE && stop.kind !== 'inside') {
      const parts = syntax.split(q.body.p.text, from, end, ',').filter(x => inside(x, h.pos)), near = q.body.p.text.slice(h.pos, h.pos + 80);
      if (parts.length) only = parts[0];
      if (/^(\+\+|--)/.test(near) || new RegExp('^' + source.PATH + '\\s*(\\+\\+|--)').test(near)) return this.usesIn(h.call, from, end, h.until, only).filter(u => u.event !== undefined && r.addr[u.event] === r.addr[stop.event]);
    }
    return this.withBoxes(this.usesIn(h.call, from, end, h.until, only), h, q, only || [from, end]);
  }

  // ---------------------------------------------------------------- values

  value(u) {
    const { j, story } = this;
    if (u.made !== undefined) { const c = j.calls[u.made], v = c.end < 0 ? null : story.resultOf(c, Picture.atEvent(j, c.end, u.call >= 0 ? u.call : this.ours(c.parent))); return v ? v.text : u.shown || this.valueOfThing(c); }
    if (u.type) return Picture.atEvent(j, u.e, u.call).value(u.addr, u.type, u.name).text;
    if (u.event === undefined) return '';
    if (this.isGone(this.r.addr[u.event], u.event)) return 'memory that was given back';
    const thing = this.behind(u);
    if (thing) return Picture.atEvent(j, u.event, u.call).value(thing.addr, thing.type, u.name).text;
    const v = story.value(u.event, Picture.atEvent(j, u.event, u.call), this.typeOf(u), u.name);
    return v ? v.text : '';
  }
  /** A function that gives back a whole struct or text: what was in the variable of its return line? */
  valueOfThing(c) {
    const type = c.die && typeOf(c.die), n = type && type.tag === 'struct' && c.last >= 0 && c.end >= 0 ? this.t.lastReturn(c) : -1, name = n >= 0 ? this.returnText(n) : '';
    if (!PATH.test(name)) return '';
    const p = Picture.atEvent(this.j, this.j.endOf(n), c.id), x = p.look(name);
    return x ? p.value(x.addr, x.type, name).text : '';
  }
  typeOf(u) {
    const { j, story } = this, known = story.typeAt(u.event), alias = j.rec.size[u.event] === 8 && u.call >= 0 && j.calls[u.call].die && /^\w+$/.test(u.name || '') ? variables(j.calls[u.call].die).find(v => v.name === u.name && v.type && v.type.tag === 'reference') : null;
    if (alias) return alias.type;
    const out = /^(.*)\.(?:top|front|back|at)\(/.exec(u.name || ''), list = out && u.call >= 0 ? j.typeOfName(j.calls[u.call], out[1]) : null;
    if (list) { const item = itemOf(list); return item && sizeOf(item) === j.rec.size[u.event] ? item : null; }
    if (known && known.tag === 'struct') return null;
    if (known && known.tag !== 'array' || !(u.call >= 0 && j.calls[u.call].die && u.name)) return known;
    const m = /^(\**)\s*(.*)$/s.exec(u.name);
    const all = /^(\w+)((?:\[0\])+)$/.exec(flat(m[2])), whole = all && all[2].length > 3 ? j.typeOfName(j.calls[u.call], all[1]) : null;
    if (whole && whole.tag === 'array' && lengths(whole).length === all[2].length / 3) return typeOf(whole);      // table[a][b]
    let t = j.typeOfName(j.calls[u.call], flat(m[2]), j.rec.codes[j.rec.where[u.event]] - j.rec.base - 1);
    for (let k = 0; t && k < m[1].length; k++) t = t.tag === 'pointer' || t.tag === 'array' ? typeOf(t) : null;
    return t && sizeOf(t) === j.rec.size[u.event] ? t : null;
  }
  /** Is this place in memory that was given back before event e? */
  isGone(a, e) { const b = a > 4096 ? this.j.blockAt(a, e) : null; return !!b && b.freed >= 0 && b.freed < e; }
  /** x is another name for a thing (Player &x): the event read where it is. Gives the thing itself */
  behind(u) {
    const { j } = this, r = j.rec;
    if (u.event !== undefined && r.size[u.event] === 8 && this.isGone(r.number(u.event), u.event)) return null;
    if (u.event === undefined || r.size[u.event] !== 8 || !(u.call >= 0) || !j.calls[u.call].die || !/^\w+$/.test(u.name)) return null;
    const t = j.typeOfName(j.calls[u.call], u.name, r.codes[r.where[u.event]] - r.base - 1);
    return t && t.tag !== 'pointer' && variables(j.calls[u.call].die).some(v => v.name === u.name && v.type && v.type.tag === 'reference') ? { addr: r.number(u.event), type: t } : null;
  }
  words(u) { return { name: short(u.name, 70), value: short(this.value(u), 200) }; }
  /** From a value on the screen to the place where we ask */
  nowOf(u, lead = !!u.lead) {
    if (u.made !== undefined) return { made: u.made, call: u.call, name: u.name, lead, shown: u.shown };
    if (u.by && u.by.length && !lead && (this.isFixed(this.r.addr[u.event]) || this.isGone(this.r.addr[u.event], u.event))) return this.nowOf(u.by[u.by.length - 1], true);        // a letter of a text in the program: the arrow to it is the interesting thing
    if (u.type) return { addr: u.addr, type: u.type, e: u.e, call: u.call, name: u.name, lead };
    const thing = lead ? null : this.behind(u);
    if (thing) return { ...thing, e: u.event, call: u.call, name: u.name };
    return { addr: this.r.addr[u.event], type: this.typeOf(u), e: u.event, call: u.call, name: u.name, lead, others: lead ? [] : u.by || [] };
  }
  isFixed(a) { const f = a - this.r.base; return this.j.elf.fixed.some(x => f >= x.addr && f < x.addr + x.size); }
  newest(addr, size, e) { let best = -1, at = addr; for (let a = addr; a < addr + Math.min(size, 8192); a++) { const w = this.j.lastWrite(a, e); if (w > best) { best = w; at = a; } } return { at, w: best }; }
  read8(addr, e) { const b = this.j.memoryAt(e).read(addr, 8); return b ? Number(b.readBigUInt64LE(0)) : 0; }
  textAt(p, e) { return p > 4096 ? this.j.memoryAt(e).text(p, 1 << 16) : null; }
  /** The parts of a thing in the memory: the fields of a struct, the values of a list */
  parts(now) {
    const { j } = this;
    let { type, addr, name } = now;
    if (!type || now.letter !== undefined || isText(type)) return [];
    let sign = '.';
    if (type.tag === 'pointer') { const to = typeOf(type), p = this.read8(addr, now.e); if (!to || to.tag !== 'struct' || !p || !j.memoryAt(now.e).read(p, 1)) return []; type = Picture.atEvent(j, now.e, now.call).realClass(p, to); addr = p; sign = '->'; }
    const one = (n, a, t) => ({ name: n, addr: a, type: t, e: now.e, call: now.call });
    if (LISTS.has(boxOf(type)) && boxOf(type) !== 'bits') return contents(j.memoryAt(now.e), addr, type, 60).items.map((x, i) => (x.key ? one(`the value of ${Picture.atEvent(j, now.e, now.call).value(x.key.addr, x.key.type, '', 1).text}`, x.addr, x.type) : one(`${name}[${i}]`, x.addr, x.type)));
    if (boxOf(type)) return [];
    if (type.tag === 'struct') return members(type).filter(m => m.name && !m.bitSize && typeOf(m)).slice(0, 40).map(m => one(`${name}${sign}${m.name}`, addr + (m.offset || 0), typeOf(m)));
    if (type.tag === 'array') { const item = typeOf(type), size = sizeOf(item); return size ? Array.from({ length: Math.min(40, Math.floor(sizeOf(type) / size)) }, (_, i) => one(`${name}[${i}]`, addr + i * size, item)) : []; }
    return [];
  }

  // ---------------------------------------------------------------- the output

  /** The piece of the output with the wrong place */
  begin(at, size) {
    const out = printed(this.v), k = out.at.findLastIndex(x => x <= at);
    if (k < 0) return null;
    const event = out.events[k], text = this.r.text(event), q = at - out.at[k];
    if (!text.slice(0, q).trim()) this.gap = { from: k ? out.events[k - 1] : -1, to: event, empty: [] };      // perhaps something is missing before it
    return { event, text, at: q, size: Math.max(1, Math.min(size, text.length - q)) };
  }
  /** A library function wrote this text, for example printf(). Which argument made the wrong place of it?
   *  { now } one value: we go on there alone. { used } the person must say it */
  fromText(e, text, at, size) {
    const { j, r } = this, own = this.ours(j.callOf[e]);
    if (own < 0) return null;
    let h = r.kind[e] === PRINT && !r.isExact(e) && j.stepOf[e] >= 0 ? this.spot(own, e, this.pos(e) >= 0 && j.callOf[e] === own ? this.pos(e) : this.story.positionOf(j.stepOf[e]), j.stepOf[e]) : this.here({ event: e, kind: 'library' }), below = '';
    const first = h, way = [];
    for (let deep = 0; deep < 6 && h.pos >= 0; deep++) {
      const q = this.piece(h);
      if (!q) break;
      const { p } = q.body, calls = syntax.callsIn(p, q.from, q.end), c = below ? calls.find(x => x.name === below) : calls.find(x => x.from === h.pos) || calls.find(x => x.name in WRITES || LETTER.test(x.name) || /printf$/.test(x.name)), raw = k => p.raw.slice(...c.args[k]);
      const uses = only => this.usesIn(h.call, q.from, q.end, h.until, only);
      if (!below && /<</.test(p.text.slice(q.from, q.end)) && !(c && (c.name in WRITES || LETTER.test(c.name) || /printf$/.test(c.name)))) {      // cout << a << b: the place stands in front of its value
        const one = this.shifted(e, own, p, q, h.pos);
        return one ? { ...this.fromArgument(h, q, one, 's', at, text), ask: h } : { ask: h, used: uses(null) };
      }
      if (c && !below && LETTER.test(c.name) && c.args.length) return { ...this.fromArgument(h, q, c.args[0], 'c', at, text), ask: first, way };
      if (c && !below && c.name in WRITES && c.args[WRITES[c.name]]) return { ...this.fromArgument(h, q, c.args[WRITES[c.name]], 's', at, text), ask: first, way };
      const k = c ? c.args.findIndex((_, i) => /^"/.test(raw(i))) : -1;
      if (k >= 0) {
        const list = c.args.slice(k + 1), known = i => { const x = list[i] ? this.pointerOf(h, list[i], uses(list[i])) : null, t = x ? this.textAt(x.p, h.until) : null; return t && !t.open ? t.text : null; };
        const all = segments(raw(k), text, known), hits = all ? all.filter(s => s.from < at + size && s.to > at) : [], one = hits.length === 1 && hits[0].arg !== undefined ? hits[0] : null, rest = () => list.flatMap(a => uses(a)).filter((u, i, l) => l.findIndex(w => w.name === u.name) === i);
        if (one && list[one.arg]) { const x = this.fromArgument(h, q, list[one.arg], one.kind, at - one.from, text.slice(one.from, one.to)); return { ...x, used: x.used && x.used.length ? x.used : rest(), ask: deep ? h : first, way, exact: true }; }
        return { used: rest(), ask: deep ? h : first, way, exact: true };
      }
      if (c && deep === 0 && /^f?printf$/.test(c.name)) { const x = this.fromArgument(h, q, c.args[c.name === 'printf' ? 0 : 1], 's', at, text); if (x.now) return { ...x, ask: first, way }; }      // printf(text)
      // void say(const char *format, ...): the values stand in the line that calls it
      const up = j.calls[h.call], from = this.ours(up.parent);
      if (from < 0 || !(c && (below || /^v/.test(c.name) || c.args.some((_, i) => /^\w*(ap|args|list|va)\w*$/i.test(raw(i)))))) return { used: uses(null), ask: h, way };
      way.push({ step: h.step });
      below = shortOf(up); h = this.spot(from, up.at, this.siteOf(up), up.by);
    }
    return null;
  }
  /** cout << a << 5 << f(b): which of them was printed by event e? The place can be the sign <<, or something inside of the value. A value like 5 has no place: then the place is still the one before */
  shifted(e, own, p, q, pos) {
    const { j, r } = this, t = p.text, signs = [];
    for (let i = q.from; i < q.end; i++) { if ('([{'.includes(t[i])) i = syntax.close(t, i) - 1; else if (t.startsWith('<<', i)) signs.push(i++); }
    const list = signs.map((s, i) => { let from = s + 2, end = signs[i + 1] === undefined ? q.end : signs[i + 1]; while (from < end && /\s/.test(p.raw[from])) from++; while (end > from && /[\s;]/.test(p.raw[end - 1])) end--; return [from, end, s]; }).filter(([a, b]) => !/^(std\s*::\s*)?(setw|setprecision|setfill|setbase|setiosflags|fixed|scientific|hex|dec|oct|left|right|internal|(no)?(boolalpha|showpos|showpoint|showbase|uppercase|unitbuf)|flush)\b/.test(p.raw.slice(a, b)));
    let k = list.findIndex(([, end, s]) => pos >= s && pos < end);
    for (let d = e - 1, i = 0; k >= 0 && d >= 0 && i < 200; d--, i++) { if (r.thread[d] !== r.thread[e]) continue; if (r.where[d] !== r.where[e] || r.kind[d] === BLOCK) { if (j.callOf[d] === own) break; continue; } if (r.kind[d] === PRINT) k++; }
    return list[k] ? list[k].slice(0, 2) : null;
  }
  /** Where does the text begin that this argument points to? { p, use } */
  pointerOf(h, range, uses) {
    const { j, r } = this, body = this.body(h.call), text = body.p.raw.slice(...range).replace(/\s*(\.|->)\s*(c_str|data)\s*\(\s*\)$/, '').trim(), direct = PATH.test(text) && !/^[&(]/.test(text) ? Picture.atEvent(j, h.until, h.call).look(text) : null;
    if (direct && isText(direct.type)) {
      const use = { name: text, addr: direct.addr, type: direct.type, e: h.until, call: h.call };
      if (boxOf(direct.type)) { const t = textOfBox(j.memoryAt(h.until), direct.addr, direct.type); return t ? { p: t.at, use: null } : null; }
      return direct.type.tag === 'array' ? { p: direct.addr, use: null } : { p: this.read8(direct.addr, h.until), use };
    }
    const kid = uses.length === 1 && uses[0].made !== undefined ? uses[0] : null;
    if (kid) { const p = this.rawResult(kid.made); return p ? { p, use: kid } : null; }
    const u = uses.filter(x => x.event !== undefined && r.size[x.event] === 8 && isText(this.story.typeAt(x.event))).sort((a, b) => b.event - a.event)[0];
    return u ? { p: r.number(u.event), use: u } : null;
  }
  /** One argument of printf() made the wrong place. text: what it printed, at: the wrong letter of it */
  fromArgument(h, q, range, kind, at, text) {
    const uses = this.usesIn(h.call, q.from, q.end, h.until, range), written = q.body.p.raw.slice(...range).trim();
    if (kind === 's') {
      const x = this.pointerOf(h, range, uses), t = x ? this.textAt(x.p, h.until) : null, whole = t ? t.text : '';
      const from = !whole ? -1 : text.includes(whole) ? text.indexOf(whole) : whole.startsWith(text.trim()) && text.trim() ? text.indexOf(text.trim()) : -1;
      if (from >= 0 && at >= from && at - from < whole.length) return { now: { letter: x.p + Buffer.byteLength(whole.slice(0, at - from)), p: x.p, use: x.use, e: h.until, call: h.call, name: written } };
      if (x && x.use && whole.trim() === text.trim()) return { now: this.nowOf(x.use, true) };
    }
    const boxes = this.withBoxes([], h, q, range).filter(b => b.name === written.replace(/\s/g, ''));
    if (boxes.length && !uses.some(u => u.event !== undefined && !u.leads)) return isText(boxes[0].type) ? { now: this.nowOf(boxes[0]) } : { used: boxes };
    const values = uses.filter(u => !u.leads), one = values.length === 1 ? values[0] : PATH.test(written) ? values.slice().sort((a, b) => (b.event || 0) - (a.event || 0))[0] : null;
    const fits = one && (one.made !== undefined ? one.name.replace(/\s/g, '') === written.replace(/\s/g, '') : PATH.test(written));
    if (fits && one.made !== undefined) one.shown = text.trim();
    if (fits) return { now: { ...this.nowOf(one), others: uses.filter(u => u !== one) } };
    return { used: uses };
  }
  /** The number that a function gave back, for example a pointer */
  rawResult(id) { const { j, r } = this, c = j.calls[id]; if (c.end < 0) return 0; for (let e = c.end - 1, k = 0; e > c.at && k < 2000; e--, k++) { if (r.thread[e] !== c.thread) continue; if (j.callOf[e] !== id) { let d = j.callOf[e]; while (d >= 0 && j.calls[d].parent !== id) d = j.calls[d].parent; if (d >= 0) return this.rawResult(d); continue; } if ((r.kind[e] === LOAD || r.kind[e] === STORE) && r.size[e] === 8) return r.number(e); } return 0; }

  // ---------------------------------------------------------------- going back

  /** Goes back alone as long as it is clear. now: { addr, type, e } a value, { letter, e } one letter of a text, { made } what a function gave back. Gives the next question */
  go(now) {
    const { j, r, t } = this, way = [], leads = [], lead = u => { if (u && !leads.some(x => x.name === u.name)) leads.push({ ...u, lead: true }); };
    for (let k = 0; k < ALONE; k++) {
      let stops, addr = -1, before = now.e;
      for (const u of now.others || []) lead(u);
      if (now.made !== undefined) {
        const x = this.result(now, lead);
        if (x.now) { way.push(...x.way); now = x.now; continue; }
        ({ stops, before } = x);
      } else {
        if (now.letter !== undefined && this.isFixed(now.letter)) { if (!now.use) return { lost: true, way }; now = this.nowOf(now.use, true); continue; }      // "yes" stands in the program itself: then the arrow to it is the interesting thing
        if (now.letter !== undefined) { if (now.use) lead(now.use); addr = now.letter; } else {
          const x = this.aim(now);
          if (x.letter !== undefined) { now = { ...now, ...x }; continue; }
          addr = x.at;
        }
        stops = t.who(addr, now.e);
      }
      const cut = stops.findIndex(s => s.made || s.kind === 'made');
      if (cut >= 0) stops = stops.slice(0, cut + 1);
      if (!stops.length) { if (now.use) { now = this.nowOf(now.use, true); continue; } return { lost: true, way }; }
      const same = this.unchanged(stops, before);
      if (same) { way.push(...stops.slice(0, same.index)); return { stop: same.stop, now, used: same.used, way, leads, before: same.before }; }
      stops.forEach((s, i) => { if (i < stops.length - 1) for (const u of this.beside(s)) lead(u); });
      while (stops.length > 1) { const s = stops[stops.length - 1], nowhere = s.kind === 'made' && s.event >= 0 && !(s.step >= 0) && !this.place(this.here(s)).line;      // a constant that was given: the event before it has no line of its own
        if (s.event >= 0 && !nowhere || s.step >= 0 || s.place || s.spot || /^(start|outside|never|long_ago|unseen)$/.test(s.kind)) break; stops.pop(); }      // the library gave it, but no line of the program stands there: the line that took it is the interesting one
      stops.forEach((s, i) => { s.until = i ? this.timeOf(stops[i - 1]) : before; });
      const stop = stops[stops.length - 1], read = stops.length > 1 ? this.timeOf(stops[stops.length - 2]) : before;
      way.push(...stops);
      if (stop.kind === 'library' && stop.addr !== undefined && r.kind[stop.event] === COPY && !r.isFill(stop.event)) {      // snprintf(line, …, "%d", x): go on with x
        const b = r.bytes(stop.event), end = b ? b.indexOf(0) : -1, all = b ? b.subarray(0, end < 0 ? b.length : end) : null, i = stop.addr - r.addr[stop.event];
        const x = all && i < all.length ? this.fromText(stop.event, all.toString('utf8'), all.subarray(0, i).toString('utf8').length, 1) : null;
        if (x && x.now) { way.push(...(x.way || [])); now = x.now; continue; }
        if (x && x.used && x.exact) return { stop, now, used: x.used, way, leads, before: read };
      }
      return { stop, now, way, leads, before: read, addr };
    }
    return { lost: true, way };
  }
  timeOf(s) { const c = s.kind === 'returned' && s.call !== undefined ? this.j.calls[s.call] : null; return c && c.end >= 0 ? c.end : s.event; }
  /** Which byte tells most about this value? Of a text and of a list: the one that was written last */
  aim(now) {
    const { type, addr, e } = now, m = this.j.memoryAt(e);
    if (!type || now.lead) return { at: this.newest(addr, now.size || (type ? Math.max(1, sizeOf(type)) : 1), e).at };
    if (isText(type)) {
      const box = boxOf(type) ? textOfBox(m, addr, type, 1 << 16) : null, p = box ? box.at : type.tag === 'array' ? addr : this.read8(addr, e), t = box ? box : p > 4096 ? m.text(p, 1 << 16) : null;
      const size = t ? Buffer.byteLength(t.text) + (type.tag === 'array' ? 1 : 0) : 0, word = box ? this.newest(addr + wordOf(type), 8, e) : null;
      if (type.tag === 'pointer') return p && t && !this.isFixed(p) && this.newest(p, Math.max(1, size), e).w >= 0 ? { letter: this.newest(p, Math.max(1, size), e).at, p, use: { name: now.name, addr, type, e, call: now.call } } : { at: addr };
      const x = size ? this.newest(p, size, e) : { at: addr, w: -1 };
      return { at: word && word.w > x.w ? word.at : x.at };
    }
    if (boxOf(type)) { const a = this.newest(addr + wordOf(type), 8, e), items = LISTS.has(boxOf(type)) ? contents(m, addr, type, 200).items : [], all = [a, ...items.map(i => this.newest(i.addr, Math.min(64, sizeOf(i.type)), e))]; return { at: all.reduce((x, y) => (y.w > x.w ? y : x)).at }; }
    return { at: this.newest(addr, Math.max(1, sizeOf(type)), e).at };
  }
  /** What a function gave back: { stops } or { now } go on inside of it */
  result(now, lead) {
    const { j, t, r } = this, c = j.calls[now.made], type = c.die && typeOf(c.die), n = c.last >= 0 ? t.lastReturn(c) : -1, end = c.end < 0 ? r.n - 1 : c.end, back = n >= 0 ? [{ kind: 'returned', step: n, event: j.steps[n].event }] : [];
    if (n < 0) return { stops: [], before: end };
    const written = this.returnText(n);
    if (isText(type) && type.tag === 'pointer' && !now.lead) { const p = this.rawResult(c.id), x = p && this.textAt(p, end); if (x && !this.isFixed(p)) { const w = this.newest(p, Math.max(1, Buffer.byteLength(x.text)), end); if (w.w >= 0) { lead(now); return { way: back, now: { letter: w.at, p, e: end, call: c.id, name: written } }; } } }
    if (type && type.tag === 'struct') {
      const x = PATH.test(written) ? Picture.atEvent(j, j.endOf(n), c.id).look(written) : null;
      if (x) return { way: back, now: { addr: x.addr, type: x.type, e: j.endOf(n) + 1, call: c.id, name: written } };
      return { stops: [{ kind: 'made', made: true, step: n, event: Math.min(end, j.endOf(n)), ret: true }], before: end };
    }
    if (isMath(written)) return { stops: [{ kind: 'made', made: true, step: n, event: Math.min(end, this.at(n).until), ret: true }], before: end };      // a < b: the line made something new
    const stops = t.returned(c.id, end, 8, null), first = stops[0], p = first && first.event >= 0 ? j.at(first.event) : null, here = p && p.line === j.steps[n].line && p.file === j.steps[n].file && j.callOf[first.event] === c.id;
    if (!stops.length) return { stops: [{ kind: 'made', made: true, step: n, event: Math.min(end, this.at(n).until), ret: true }], before: end };
    return { stops: here ? stops : [...back, ...stops], before: end };
  }
  returnText(n) { const m = /\breturn\b\s*(.*?)\s*;/.exec(this.story.text(n)); return m ? m[1].replace(/^\((.*)\)$/, '$1').trim() : ''; }
  /** x = list[i]: the value came from there, but i can be wrong too. Everything that this line used beside the value itself */
  beside(s) {
    const { r } = this, w = s.kind === 'given' ? s.store : s.event;
    if (!(w >= 0) || !/^(copied|given)$/.test(s.kind) || r.kind[w] !== STORE) return [];
    const all = this.usesOf(s), value = r.big(w), mine = all.filter(u => u.event !== undefined && r.big(u.event) === value).sort((a, b) => b.event - a.event)[0];
    return all.filter(u => u !== mine && !(u.made !== undefined && !mine));
  }
  /** A function got this value and gave it back as it was, but another "return" stands there, and its check said no: { stop, used, index, before } */
  unchanged(stops, before) {
    const { j, t } = this;
    for (const [i, s] of stops.entries()) {
      const c = s.kind === 'given' && i ? j.calls[s.call] : null;
      if (!c || !c.own || c.end < 0 || c.end > before || this.been.has('r' + c.id) || c.last < 0) continue;
      this.been.add('r' + c.id);
      const n = t.lastReturn(c);
      const h = this.at(n);
      if (this.returnText(n) && (this.around(h).length || this.otherReturns(n).length)) { const stop = { kind: 'returned', step: n, event: h.until, ret: true }; return { stop, used: this.usesOf(stop, h), index: i, before: c.end }; }
    }
    return null;
  }

  // ---------------------------------------------------------------- checks

  /** One check with its answer. more: label = the "case" of a switch, then = what would have happened */
  check(call, s, n, yes, more = {}) { return { s, call, step: n, event: this.j.steps[n].event, yes, ...more }; }
  labelAbove(s, pos) { const t = s.p.text, all = [...t.slice(s.body[0], pos).matchAll(/\b(case\b((?:[^:;{}]|::)*)|default\s*):(?!:)/g)]; const m = all[all.length - 1]; return m ? (m[2] === undefined ? 'default' : m[2].trim()) : ''; }
  /** The step where the head of this statement ran the last time before step n */
  headStep(call, s, n) {
    const { steps } = this.j, file = this.j.calls[call].file, from = syntax.lineOf(file, s.head[0]), to = syntax.lineOf(file, s.head[1] - 1);
    for (let q = n, k = 0; q >= 0 && k < FAR; q = this.story.prev[q], k++) if (steps[q].line >= from && steps[q].line <= to && steps[q].file === file && inside(s.head, this.story.positionOf(q))) return q;
    return -1;
  }
  asks(s) { return !s.each && s.kind !== 'each' && !!syntax.textOf(s, s.cond); }
  /** The checks that let this place run, the nearest first */
  around(h) {
    const body = h.pos >= 0 ? this.body(h.call) : null, out = [];
    if (!body || h.step < 0) return out;
    for (const s of syntax.around(body, h.pos)) {
      if (!this.asks(s)) continue;
      const q = this.headStep(h.call, s, h.step);
      if (q >= 0 && !(s.kind === 'do' && this.j.steps[q].event > h.until)) out.push(this.check(h.call, s, q, s.kind === 'switch' ? true : inside(s.body, h.pos), s.kind === 'switch' ? { label: this.labelAbove(s, h.pos) } : {}));
    }
    return out;
  }
  stepsOn(file, line) {
    if (!this.on.size) this.j.steps.forEach((s, n) => { let m = this.on.get(s.file); if (!m) this.on.set(s.file, m = new Map()); const l = m.get(s.line); if (l) l.push(n); else m.set(s.line, [n]); });
    return (this.on.get(file) || new Map()).get(line) || [];
  }
  /** Every time that this check was asked between two events, the newest first: [{ step, ok, to }]. call null: in every call */
  visits(call, file, s, after, before, most = 300) {
    const { j, story } = this, { steps } = j, out = [], isHead = q => q >= 0 && steps[q].file === file && inside(s.head, story.positionOf(q));
    for (let line = syntax.lineOf(file, s.head[0]), end = syntax.lineOf(file, s.head[1] - 1); line <= end; line++) {
      const l = this.stepsOn(file, line);
      let lo = 0, hi = l.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (steps[l[m]].event < before) lo = m + 1; else hi = m; }
      for (let i = lo - 1, k = 0; i >= 0 && out.length < most && k < 20000; i--, k++) {
        const n = l[i], m = story.next[n];
        if (steps[n].event <= after) break;
        if ((call !== null && steps[n].call !== call) || !isHead(n)) continue;
        if (m >= 0 && isHead(m) && (steps[m].back >= 0 || steps[m].line !== line)) continue;                     // the check goes on in the next step
        const x = story.findCheck(n, s);
        if (x && x.ok !== null) out.push({ step: n, ok: x.ok, to: x.to });
      }
    }
    return out.sort((a, b) => b.step - a.step);
  }
  /** This place did not run between two events. Which check said no? */
  saidNo(call, file, body, pos, after, before) {
    const { story, j } = this, then = { line: syntax.lineOf(file, pos), text: source.line(file, syntax.lineOf(file, pos)).trim() };
    for (const s of syntax.around(body, pos)) {
      if (!this.asks(s)) continue;
      const all = this.visits(call, file, s, after, before), want = inside(s.body, pos);
      if (!all.length) continue;
      if (s.kind === 'switch') { const label = this.labelAbove(s, pos), other = all.find(v => { const x = v.to >= 0 ? story.labelOf({ s, to: v.to }) : null; return x && x.replace(/^case\s*/, '').trim() !== label; }); if (other && label) return this.check(j.steps[other.step].call, s, other.step, false, { label, then }); continue; }
      const list = LOOPS.has(s.kind) ? all.filter(v => !v.ok && !this.hadRound(s, v.step)) : all.filter(v => v.ok !== want), v = call === null ? list[list.length - 1] : list[0];
      if (v) return this.check(j.steps[v.step].call, s, v.step, v.ok, { then });
    }
    return null;
  }
  /** Did this loop go round before its check said no at step n? */
  hadRound(s, n) { const { story } = this, { steps } = this.j; let p = story.prev[n]; while (p >= 0 && steps[n].back >= 0 && steps[p].line === steps[n].line) { n = p; p = story.prev[n]; } const at = p >= 0 ? story.positionOf(p) : -1; return at >= s.from && at < s.end; }
  /** All places in a function that give this variable another value */
  setters(body, name) {
    const t = body.p.text, out = [];
    for (const m of t.slice(body.from, body.end).matchAll(new RegExp(`(?<!\\w)${name}\\b`, 'g'))) {
      const pos = body.from + m.index, after = t.slice(pos + name.length, pos + name.length + 200), head = t.slice(Math.max(body.from, pos - 200), pos);
      if (/^(?:\s*\[[^\]]*\])*\s*(?:=(?!=)|[-+*/%&|^]=|<<=|>>=|\+\+|--)/.test(after) || /(?:\+\+|--)\s*[\w.>-]*$/.test(head) || /[(,]\s*&\s*[\w.>-]*$/.test(head) || (FILLS.test(head) && /^\s*[,)\[+]/.test(after) && !/,/.test(head.slice(head.lastIndexOf('(')))) || /^\s*(?:\.|->)\s*(?:push|insert|emplace|append|pop|erase|clear|resize|assign|reset|swap)\w*\s*\(/.test(after)) out.push(pos);
    }
    return out;
  }
  /** Checks that said no, so another line did not give this variable a new value */
  skipped(name, call, after, before) {
    const { j } = this, last = (/(\w+)(?:\s*\[[^\]]*\])*\s*\)*\s*$/.exec(name || '') || [])[1], out = [];
    if (!last || /^\d/.test(last)) return out;
    const bodies = new Map(), add = c => { const k = `${c.file}:${c.line}`; if (c.own && c.line && !bodies.has(k)) bodies.set(k, c); };
    if (call !== null) add(j.calls[call]); else for (const c of j.calls) { if (c.at >= before || bodies.size > 2000) break; if (c.end < 0 || c.end > after) add(c); }
    for (const c of bodies.values()) {
      if (out.length > 30) break;
      if (call === null && c.die && /^\w+$/.test(name) && variables(c.die).some(v => v.name === last)) continue;          // another variable with the same name
      const body = syntax.bodyOf(c.file, c.line);
      for (const pos of this.setters(body, last)) { const x = this.saidNo(call, c.file, body, pos, after, before); if (x && !out.some(y => y.step === x.step && y.s === x.s)) out.push(x); }
    }
    return out.sort((a, b) => (call === null ? a.event - b.event : b.event - a.event)).slice(0, 4);
  }
  /** Other "return" lines of this function, whose check said no before */
  otherReturns(n) {
    const { j } = this, c = j.calls[j.steps[n].call], body = this.body(c.id), mine = body ? this.piece(this.at(n)) : null, out = [];
    if (!body || !mine) return out;
    for (const m of body.p.text.slice(body.from, body.end).matchAll(/\breturn\b/g)) {
      const pos = body.from + m.index, x = pos >= mine.from && pos < mine.end ? null : this.saidNo(c.id, c.file, body, pos, c.at, j.steps[n].event + 1);
      if (x && !out.some(y => y.step === x.step && y.s === x.s)) out.push(x);
    }
    return out.sort((a, b) => b.event - a.event).slice(0, 4);
  }
  /** Lines before step n that could have left the loop or the function, but their check said no */
  exits(n) {
    const { j } = this, h = this.at(n), body = this.body(h.call), c = j.calls[h.call], out = [];
    if (!body || h.pos < 0) return out;
    const mine = syntax.around(body, h.pos), loop = mine.find(s => LOOPS.has(s.kind) || s.each || s.kind === 'each'), head = loop ? this.headStep(h.call, loop, n) : -1, begin = head >= 0 ? j.steps[head].event - 1 : c.at, now = j.steps[n].event + 1, branch = (s, p) => (inside(s.body, p) ? 1 : 2);
    for (const m of body.p.text.slice(body.from, body.end).matchAll(LEAVES)) {
      const pos = body.from + m.index;
      for (const s of syntax.around(body, pos)) {
        if (s.kind !== 'if') break;                            // a loop, or a switch: "break" only leaves the switch
        if (mine.includes(s) && branch(s, pos) === branch(s, h.pos)) break;
        const inLoop = loop && s.from >= loop.body[0] && s.from < loop.body[1], line = syntax.lineOf(c.file, pos);
        for (const v of this.visits(h.call, c.file, s, inLoop ? begin : c.at, now, 60)) if (v.ok !== inside(s.body, pos) && !out.some(x => x.step === v.step && x.s === s)) out.push(this.check(h.call, s, v.step, v.ok, { then: { line, text: source.line(c.file, line).trim() } }));
        break;
      }
    }
    return out.sort((a, b) => b.event - a.event).slice(0, 60);
  }
  /** The last loop around this step (or around the call of its function) that ended before the value was used: with one more round the value would be another one */
  loopEnd(n, before) {
    const { j, story } = this;
    for (let k = 0; n >= 0 && k < 12; n = this.callerOf(j.steps[n].call), k++) {
      const call = j.steps[n].call, body = this.body(call), pos = story.positionOf(n);
      if (!body) return null;
      for (const s of syntax.around(body, pos)) {
        if (!LOOPS.has(s.kind)) continue;
        let last = n;
        for (let q = n, i = 0; q >= 0 && i < FAR; q = story.next[q], i++) { const p = story.positionOf(q); if (p < s.from || p >= s.end) break; last = q; }
        const next = story.next[last], out = next >= 0 ? j.steps[next].event : j.callEnd(call);
        if (out > before || out < j.steps[n].event) continue;
        const text = { line: syntax.lineOf(j.calls[call].file, s.from), text: source.line(j.calls[call].file, syntax.lineOf(j.calls[call].file, s.from)).trim() }, p = story.positionOf(last);
        if (inside(s.head, p)) { const x = this.asks(s) ? story.findCheck(last, s) : null; return x && x.ok === false ? this.check(call, s, last, false, { then: text, ends: true }) : null; }
        const c = this.around(this.at(last)).find(x => x.s !== s && x.s.from >= s.from);
        return c ? { ...c, then: text, ends: true } : null;
      }
    }
    return null;
  }
  callerOf(call) { const c = this.j.calls[call]; return c ? c.by : -1; }

  // ---------------------------------------------------------------- the questions

  /** The answers are explained in engine/tape/why.js. Here is one more: l0 = the program took the wrong one (the arrow or the number that led to the value is wrong) */
  ask({ answers = [], ...from }) {
    const id = JSON.stringify(from), key = k => id + '|' + answers.slice(0, k).join(' ');
    let k = answers.length;
    while (k > 0 && !this.known.has(key(k))) k--;
    let state = this.known.get(key(k));
    if (!state) { this.been = new Set(); this.gap = null; state = { q: this.first(from), gap: this.gap, been: new Set(this.been) }; k = 0; this.known.set(key(0), state); }
    for (; k < answers.length && !state.q.found && !state.q.lost && !state.q.noCheck; k++) { this.gap = state.gap; this.been = new Set(state.been); state = { q: this.after(state.q, answers[k]), gap: this.gap, been: this.been }; this.known.set(key(k + 1), state); }
    this.state = state;
    const { go, ...q } = state.q;
    void go;
    return { ...q, asked: answers.length };
  }
  first({ at = -1, size = 1, step = -1, addr, bytes = 0, n = -1, file, line }) {
    const { j, r } = this;
    if (file) return { ...notRun(this, { file, line, n }), cut: r.lost > 0 };
    if (addr !== undefined) {
      const e = Math.max(j.endOf(n), ...j.eventsOf(n)) + 1, open = [], call = j.steps[n].call;
      for (let c = call; c >= 0; c = j.calls[c].parent) open.unshift(j.calls[c]);
      const v = j.variableAt(addr, open), type = v ? typeInside(v.type, addr - v.addr, bytes || sizeOf(v.type)) : null;
      return this.show(this.go({ addr, type: type || (v && addr === v.addr && (!bytes || bytes === sizeOf(v.type)) ? v.type : null), size: bytes || 1, e, call, name: v && addr === v.addr ? v.name : '' }));
    }
    if (at >= printed(this.v).text.length) { const l = printed(this.v).events; this.gap = { from: l.length ? l[l.length - 1] : -1, to: r.n, empty: [] }; return this.showGap(); }
    if (at >= 0) {
      const b = this.begin(at, size), x = b && this.fromText(b.event, b.text, b.at, b.size), own = b ? this.ours(j.callOf[b.event]) : -1;
      if (!b || own < 0) return { lost: true, way: [] };
      if (x && x.now) { const g = this.go(x.now); if (!g.lost) { g.way.unshift({ step: x.ask.step }, ...(x.way || [])); return this.show(g); } }
      const h = x ? x.ask : this.at(j.stepOf[b.event] >= 0 ? j.stepOf[b.event] : this.stepAt(own, b.event)), q = this.piece(h);
      return { ...this.show({ stop: { spot: h, step: h.step, event: h.until, kind: 'prints' }, used: x && x.used ? x.used : q ? this.usesIn(h.call, q.from, q.end, h.until) : [], way: [{ step: h.step }], leads: [] }), printed: short(quote(b.text), 100) };
    }
    if (step < 0) return { lost: true, way: [] };
    return this.stopped(step);
  }
  /** Where the program stopped */
  stopped(n) {
    const { card } = this.v, bad = card.status === 'used_before_set' && card.stopped && card.stopped.step === n && card.bad[0] ? card.bad[0].name : '';
    if (bad) {                                                 // later rounds of a loop can have a value: the first use is the mistake
      const s = this.j.steps[n];
      for (const first of this.stepsOn(s.file, s.line).slice(0, 50)) {
        const h = this.at(first), q = this.piece(h), u = q && this.usesIn(h.call, q.from, q.end, h.until).find(x => x.name === bad && x.event !== undefined);
        if (u && this.t.who(this.r.addr[u.event], u.event).some(x => x.kind === 'never')) return this.stopAt(first, true, true);
      }
    }
    return this.stopAt(n, card.stopped && card.stopped.step === n && card.status !== 'ok');
  }
  stopAt(n, mine, atHead = false) {
    const { card } = this.v, h = this.at(n), last = this.j.eventsOf(n).filter(e => this.j.callOf[e] === h.call && this.pos(e) >= 0).pop();
    if (!atHead && last !== undefined && this.r.kind[last] !== KIND.LEAVE) { h.pos = this.pos(last); h.until = Math.max(h.until, this.j.endOf(n)); }       // more than one statement can stand in a line: the last one stopped
    const q = this.piece(h), why = mine ? card.why : '';
    if (mine && /^(never_ends|not_finished)$/.test(card.status)) {
      const body = this.body(h.call), s = body ? [...(q && q.head ? [q.head] : []), ...syntax.around(body, h.pos)].find(x => LOOPS.has(x.kind) && this.asks(x)) : null, head = s ? this.headStep(h.call, s, n) : -1;
      if (head >= 0) return { ...this.showCheck(this.check(h.call, s, head, true)), stopped: why, endless: true };
    }
    return { ...this.show({ stop: { step: n, event: h.until, kind: 'stopped', spot: h }, used: q ? this.withBoxes(this.usesIn(h.call, q.from, q.end, h.until), h, q, [q.from, q.end]) : [], way: mine ? card.chain.filter(c => c.step >= 0 && c.step !== n).map(c => ({ step: c.step })) : [], leads: [] }), stopped: why, freed: mine ? this.freedBefore(n) : [], room: mine ? card.chain.filter(c => /^(room|size)$/.test(c.kind) && c.step >= 0 && c.step !== n).map(c => { const b = this.story.allocIn(c.step); return { step: c.step, file: c.file, line: c.line, text: c.text, value: b && b.size ? `${b.size} bytes` : '' }; }) : [] };
  }
  /** The memory that this step used was given back before. In which line? */
  freedBefore(n) {
    const { j, r } = this, out = [];
    for (const e of j.eventsOf(n)) {
      if (r.kind[e] !== LOAD && r.kind[e] !== STORE) continue;
      for (const a of [r.addr[e], r.kind[e] === LOAD && r.size[e] === 8 ? r.number(e) : 0]) {
        const b = a > 4096 ? j.blocks.findLast(x => a >= x.addr && a < x.addr + Math.max(1, x.size) && x.at < e) : null;
        if (!b || b.freed < 0 || b.freed > e || out.some(x => x.event === b.freed)) continue;
        const own = this.ours(j.callOf[b.freed]), step = own < 0 ? -1 : this.stepAt(own, b.freed);
        if (step >= 0 && step !== n && !out.some(x => x.step === step)) { const p = this.place(this.at(step)); out.push({ event: b.freed, step, file: p.file, line: p.line, text: p.text }); }
      }
    }
    return out.slice(-4);
  }
  /** An object of the library, for example a stream: these lines changed it, the newest last */
  touched(now) {
    const { j } = this, out = [], size = Math.max(1, sizeOf(now.type));
    for (let e = now.e, k = 0; k < 12; k++) {
      const { w } = this.newest(now.addr, size, e), own = w >= 0 ? this.ours(j.callOf[w]) : -1, step = own >= 0 ? this.stepAt(own, w) : -1;
      if (step < 0) break;
      const p = this.place(this.at(step));
      out.unshift({ step, file: p.file, line: p.line, text: p.text });
      e = j.steps[step].event;
    }
    return out;
  }
  /** Nobody set this place of the list. Which lines set other places of it? */
  beside_(addr, before) {
    const { j, r } = this, block = j.blockAt(addr, before), v = block ? null : j.variableAt(addr, j.calls.filter(c => c.own && c.at < before && (c.end < 0 || c.end >= before))), type = v && v.type;
    if (!type || type.tag !== 'array' || lengths(type).length !== 1) return [];
    const size = sizeOf(typeOf(type)), out = [];
    for (let i = 0; i < Math.min(400, v.size / size); i++) {
      const w = j.lastWrite(v.addr + i * size, before), own = w >= 0 && r.kind[w] === STORE ? this.ours(j.callOf[w]) : -1, step = own >= 0 ? this.stepAt(own, w) : -1;
      if (step < 0) continue;
      const p = this.place(this.at(step)), x = this.story.value(w);
      if (!out.some(o => o.line === p.line && o.file === p.file)) out.push({ step, file: p.file, line: p.line, text: p.text, value: short(`${v.name}[${i}] = ${x ? x.text : '?'}`, 80) });
    }
    return out.slice(0, 8);
  }
  after(q, answer) {
    const [, kind, n] = /^([a-z]+?)(\d*)$/.exec(answer) || [], i = Number(n), { gap } = this, { go } = q;
    this.gap = null;
    if (kind === 'miss' && gap) { this.gap = gap; return this.showGap(); }
    if (kind === 'none') return { found: true, between: true, ...this.place(this.at(q.step)), was: { used: [] }, next: q.next };
    if (kind === 'line') return { found: true, step: q.step, file: q.file, line: q.line, to: q.to, text: q.text, fn: q.fn, call: q.call, was: { value: q.value, used: q.used, check: q.check } };
    if (kind === 'u' && go.used[i]) return this.show(this.go(this.nowOf(go.used[i])));
    if (kind === 'l' && go.leads && go.leads[i]) return this.show(this.go(this.nowOf(go.leads[i], true)));
    if (kind === 'e' && go.things[i]) return this.show(this.go(this.nowOf(go.things[i])));
    if (kind === 'g' && go.places && go.places[i]) return notRun(this, { ...go.places[i], n: -1 });
    if (kind === 'c' && go.checks[i]) return this.showCheck(go.checks[i]);
    if (kind === 's' && go.skipped[i]) return this.showCheck(go.skipped[i]);
    if (kind === 'w' && n && this.j.steps[i]) {                 // this line only passed the value on: did it take the right one?
      const s = go.stops && go.stops.get(i), r = this.r;
      if (!s || !s.kind) return this.showWay(i, -1, true);
      const w = s.kind === 'given' ? s.store : s.event, h = this.here(s), value = w >= 0 && r.kind[w] === STORE;
      return this.show({ stop: s, now: value ? { addr: r.addr[w], type: this.story.typeAt(w), e: w + 1, call: s.kind === 'given' ? s.call : h.call, name: this.j.nameOf(w) } : go.now, way: [], leads: [], before: s.until === undefined ? r.n : s.until });
    }
    if (kind === 'r' && q.room && q.room[i]) {
      const h = this.at(q.room[i].step), p = this.piece(h);
      return { ...this.show({ stop: { step: h.step, event: h.until, kind: 'prints', spot: h }, used: p ? this.withBoxes(this.usesIn(h.call, p.from, p.end, h.until), h, p, [p.from, p.end]) : [], way: [], leads: [] }), memory: q.room[i].value || 'the memory' };
    }
    if (kind === 'o' && go.order && go.order[i]) return this.show(this.go({ made: go.order[i].made, name: go.order[i].name, call: q.call, e: this.j.calls[go.order[i].made].end }));
    if (kind === 'way' && q.step >= 0) return this.showWay(q.step);
    if (kind === 'call') { const up = this.callerOf(this.j.steps[q.step].call); return up >= 0 ? this.showWay(up, q.step) : { lost: true, way: [] }; }
    throw new Error('unknown answer');
  }
  /** This line should not run now. Why did it? See engine/tape/why.js */
  showWay(n, from = -1, all = false) {
    const { j } = this, h = this.at(n), checks = this.around(h).slice(0, 4), skipped = this.exits(n).filter(x => !checks.some(c => c.step === x.step && c.s === x.s)), up = this.callerOf(h.call), q = this.piece(h);
    if (from < 0 && !all && !checks.length && !skipped.length) return up >= 0 ? this.showWay(up, n) : { noCheck: true, main: true, ...this.place(h), way: [] };
    if (from < 0 && !all && checks.length + skipped.length === 1 && up < 0) return this.showCheck(checks[0] || skipped[0]);
    const used = from < 0 || !q ? [] : this.usesIn(h.call, q.from, q.end, h.until, null, j.steps[from].call).slice(0, 12), round = c => { const l = this.story.loopsAt(c.step)[0]; return l && !j.calls[l.call].cut ? this.story.roundOf(l, c.step) + 1 : 0; };
    return { ...this.place(h), here: true, calls: from < 0 ? '' : j.calls[j.steps[from].call].fn, used: used.map(u => this.words(u)), things: [], checks: checks.map(c => this.checkWords(c)), skipped: skipped.map(c => ({ ...this.checkWords(c), round: round(c) })), caller: up >= 0 ? { ...this.place(this.at(up)), fn: j.calls[h.call].fn } : null, way: [], go: { used, checks, skipped, things: [] } };
  }
  /** Something is missing in the output. After the text before it and before this text, the program asked these checks: one of them can be wrong. Or a text was empty */
  showGap() {
    const { j, r, story } = this, { from, to, empty } = this.gap, last = new Map(), first = from >= 0 ? this.stepFrom(from) : 0;
    let end = j.steps.length;
    if (to < r.n) { let lo = 0; while (lo < end) { const m = (lo + end) >> 1; if (j.steps[m].event <= to) lo = m + 1; else end = m; } }
    for (let n = Math.max(first, end - 400000); n < end; n++) {
      const s = j.steps[n], x = syntax.statementOn(s.file, s.line);
      if (!x && !source.line(s.file, s.line).trim()) continue;
      const c = story.check(n), m = story.next[n];
      if (!c || c.ok === null || !this.asks(c.s) || c.s.kind === 'switch' || (m >= 0 && j.steps[m].back >= 0 && j.steps[m].line === s.line)) continue;
      if (LOOPS.has(c.s.kind) && c.ok) continue;               // every round of a loop says yes. The end of it is the interesting answer
      const k = `${s.file} ${c.s.from} ${c.ok}`, old = last.get(k);
      last.delete(k); last.set(k, this.check(s.call, c.s, n, c.ok, { times: old ? old.times + 1 : 1 }));
    }
    const here = to < r.n ? this.stepFrom(to) : -1, mine = here >= 0 ? new Set(this.around(this.at(here)).map(c => `${c.step} ${c.s.from}`)) : new Set(), checks = [...last.values()].filter(c => !mine.has(`${c.step} ${c.s.from}`)).sort((a, b) => a.event - b.event).slice(-200);
    const place = this.place(this.at(Math.max(0, first))), next = here >= 0 ? this.place(this.at(here)) : null;
    if (!checks.length && !empty.length) return { found: true, between: true, ...place, next };
    return { ...place, gap: true, next, first: from < 0, used: empty.map(u => this.words(u)), things: [], skipped: [], way: [], checks: checks.map(c => ({ ...this.checkWords(c), times: c.times })), go: { used: empty, checks, skipped: [], things: [] } };
  }
  stepFrom(e) { const own = this.ours(this.j.callOf[e]); return this.j.stepOf[e] >= 0 ? this.j.stepOf[e] : own >= 0 ? this.stepAt(own, e) : -1; }

  // ---------------------------------------------------------------- plain data for the screen

  checkWords(c) {
    const { s, step } = c, file = this.j.calls[c.call].file, label = c.label === undefined ? '' : c.label === 'default' ? ', no case fits' : ` == ${c.label}`, text = syntax.textOf(s, s.cond), f = this.story.filled(text, step, new Picture(this.j, step));
    return { line: syntax.lineOf(file, s.head[0]), file: this.v.short(file), text: short(text + label, 90), filled: f.text && f.text !== text ? short(f.text + label, 90) : f.notes.length ? short(f.notes[0], 90) : '', yes: c.yes, ends: !!c.ends, then: c.then };
  }
  showCheck(c) {
    const { j } = this, h = { ...this.at(c.step), pos: c.s.cond[0] }, seen = { any: false, last: j.steps[c.step].event };
    for (const e of j.eventsOf(c.step)) { if (j.callOf[e] !== c.call) continue; const p = this.pos(e); if (p < 0) continue; if (inside(c.s.cond, p)) { seen.any = true; seen.last = e; } else if (seen.any) break; }
    const x = this.story.findCheck(c.step, c.s), next = x && x.to >= 0 && x.to !== c.step ? j.steps[x.to].event - 1 : -1;
    if (next > seen.last && next - seen.last < FAR) seen.last = next;      // the check called a function: its answer came later
    const used = [...this.usesIn(c.call, c.s.cond[0], c.s.cond[1], seen.last), ...this.boxes(this.at(c.step)).filter(b => syntax.textOf(c.s, c.s.cond).replace(/\s/g, '').includes(b.name))].filter((u, i, l) => l.findIndex(w => w.name === u.name) === i);
    return { ...this.place({ ...h, pos: c.s.head[0] + 1 }), check: { ...this.checkWords(c), rounds: 0 }, used: used.map(u => this.words(u)), checks: [], skipped: [], things: [], way: [], go: { used, checks: [], skipped: [], things: [] } };
  }
  /** What is the name of the thing that this stop wrote, and where does it live? { name, call }  call: null for everything that lives longer than one call */
  target(g, h) {
    const { j, r } = this, { stop, now } = g, addr = stop.kind === 'given' ? r.addr[stop.store] : stop.addr !== undefined ? stop.addr : stop.event >= 0 && r.kind[stop.event] === STORE ? r.addr[stop.event] : stop.event >= 0 && r.kind[stop.event] === COPY ? r.addr[stop.event] : -1;
    if (stop.ret || stop.kind === 'prints' || stop.kind === 'stopped') return { name: stop.ret ? 'return' : '', call: null, addr };
    const open = [];
    for (let c = stop.kind === 'given' ? stop.call : h.call; c >= 0; c = j.calls[c].parent) open.unshift(j.calls[c]);
    const v = addr > 0 ? j.variableAt(addr, open) : null, write = stop.event >= 0 && r.kind[stop.event] === STORE && stop.kind !== 'given' ? j.nameOf(stop.event) : '';
    const name = stop.name && /^(never|start)$/.test(stop.kind) ? stop.name : v && (!write || addr === v.addr || !/[[.>*]/.test(write)) ? v.name : write || now.name || '';
    const local = !v && /^\w+$/.test(name) && h.call >= 0 && j.calls[h.call].die && variables(j.calls[h.call].die).some(x => x.name === name);      // the text that a function gives back lives in the memory of the caller
    return { name, call: v && v.call ? v.call.id : local ? h.call : null, addr };
  }
  show(g) {
    const { j } = this, way = this.wayOf(g.way || []);
    if (g.lost) return { lost: true, way };
    const h0 = this.here(g.stop);
    if (h0.step < 0 && !(h0.place && h0.place.line)) return { lost: true, cut: this.r.lost > 0, way };
    const { stop, now } = g, h = h0, place = this.place(h), at = this.target({ ...g, now: now || {} }, h), used = (g.used || this.usesOf(stop, h)).filter(u => !(u.addr !== undefined && now && u.addr === now.addr)), text = h.step >= 0 ? this.story.text(h.step) : '';
    const value = !now ? '' : now.letter !== undefined ? this.wholeText(now) : now.shown || this.value(now.made !== undefined ? now : { ...now, type: now.type, event: now.type ? undefined : stop.event, e: now.e }), lib = stop.kind === 'library' || stop.kind === 'library_gave' || stop.kind === 'filled' ? stop.lib || stop.name || '' : '';
    let skipped = [];
    if (now && at.name && at.name !== 'return' && stop.kind !== 'given') skipped = this.skipped(at.name, at.call, Math.max(-1, stop.event), g.before);
    if (h.step >= 0 && (stop.ret || at.name === 'return' || /^\s*(?:}\s*)?(?:else\s+)?(?:if\s*\(.*\)\s*)?return\b/.test(text)) && !skipped.length) skipped = this.otherReturns(h.step);
    if (now && h.step >= 0 && stop.kind !== 'never') { const end = this.loopEnd(h.step, g.before); if (end && !skipped.some(x => x.step === end.step && x.s === end.s)) skipped.push(end); }
    const order = now ? this.orderOf(now.type && now.addr > 0 && !isText(now.type) ? now.addr : g.addr > 0 ? g.addr : at.addr, h, stop, now.e === undefined ? g.before : now.e, now.type) : [], stops = new Map();
    for (const s of g.way || []) { const x = this.here(s).step; if (x >= 0 && !stops.has(x)) stops.set(x, s); }
    const things = now ? this.parts(now) : [], leads = (g.leads || []).filter(u => u.name !== at.name && !used.some(w => w.name === u.name)).slice(0, 8), checks = this.around(h).slice(0, 2), kind = stop.kind;
    return { ...place, value: short(value, 240), name: at.name, made: now ? now.name || '' : '', why: /^(never|outside|unseen|long_ago|filled)$/.test(kind) ? words.stop({ ...stop, name: at.name }, at.name) : '', unset: kind === 'never', start: kind === 'start', given: !!lib, lib, way,
      used: used.map(u => this.words(u)), leads: leads.map(u => this.words(u)), checks: checks.map(c => this.checkWords(c)), skipped: skipped.map(c => this.checkWords(c)), things: things.map(u => this.words(u)), order: order.map(o => ({ name: o.name, value: o.value })), others: now && /^(never|start)$/.test(kind) && stop.addr > 0 ? this.beside_(stop.addr, g.before) : [], touched: now && isForeign(now.type) ? this.touched(now) : [], go: { used, leads, checks, skipped, things, order, stops, now }, asks: true, miss: !!this.gap, fixed: h.step < 0 };
  }
  /** sort() and other functions of the library ask a function of the program for the order. Which comparisons read this value (or its list) before it was used? */
  orderOf(addr, h, stop, before, type) {
    const { j, r, story } = this, { calls } = j;
    if (!(addr > 0)) return [];
    const block = j.blockAt(addr, before), v = block ? null : j.variableAt(addr, calls.filter(c => c.own && c.at < before && (c.end < 0 || c.end >= before))), lo = block ? block.addr : v ? v.addr : addr, hi = block ? block.addr + block.size : v ? v.addr + v.size : addr + 1, after = h.step >= 0 ? Math.min(j.steps[h.step].event, stop.event < 0 ? r.n : stop.event) : -1, out = [];
    const places = [[lo, hi]];
    if (type && type.tag === 'struct' && inStd(type)) for (let a = 0; a < Math.min(80, sizeOf(type)); a += 8) { const x = this.read8(addr + a, before), b = x > 4096 ? j.blockAt(x, before) : null; if (b) places.push([b.addr, b.addr + b.size]); }      // a list keeps its values in another place
    let host = -1;
    for (let id = this.t.lastCallBefore(before) + 0, k = 0; id >= 0 && k < 5000 && out.length < 400; id--, k++) {
      const c = calls[id];
      if (c.at <= after) break;
      if (!c.own || !c.die || c.end < 0 || c.end > before || j.siteOf(c).own || (host >= 0 && c.by !== host)) continue;
      const type = typeOf(c.die), given = variables(c.die).filter(x => x.parameter && x.name !== 'this');
      if (given.length < 2 || !type || type.tag === 'pointer' || type.tag === 'struct' || sizeOf(type) > 8) continue;
      let reads = c.by === h.step;                              // the value was put in its place by this same call
      for (let e = c.at + 1; e < c.end && e < c.at + 400 && !reads; e++) reads = r.kind[e] === LOAD && places.some(([a, b]) => r.addr[e] >= a && r.addr[e] < b);
      if (reads) { host = c.by; out.push(id); }
    }
    return out.slice(0, 40).reverse().map(id => { const c = calls[id], x = story.resultOf(c, null); return { made: id, name: short(`${shortOf(c)}(${story.argsOf(c, Picture.atEvent(j, this.begun(c), id)).map(a => a.text).join(', ')})`, 90), value: x ? x.text : '' }; });
  }
  /** The first event of a call after its arguments are written */
  begun(c) { const { r, j } = this; let e = c.at + 1; while (e < c.end && r.kind[e] !== LOAD && r.kind[e] !== BLOCK && e < c.at + 60) e++; void j; return e; }
  wholeText(now) { const t = this.textAt(now.p === undefined ? now.letter : now.p, now.e); return t ? (require('./secrets').isSecret(now.name || '', t.text) ? 'hidden' : quote(short(t.text, 200), t.open)) : '?'; }
  wayOf(way) {
    const { j, r } = this, out = [];
    for (const s of way) {
      const h = this.here(s);
      if (h.step < 0) continue;
      const p = this.place(h), l = out[out.length - 1], v = s.event >= 0 && r.kind[s.event] === STORE && j.places[r.where[s.event]].col ? this.story.value(s.event) : null;
      if (!l || l.line !== p.line || l.file !== p.file) out.push({ step: h.step, file: p.file, line: p.line, text: p.text, same: false, value: v ? short(v.text, 80) : '' });
    }
    return out.length > 12 ? [...out.slice(0, 4), { more: out.length - 11 }, ...out.slice(-7)] : out;
  }
}

module.exports = { Why, printed };
