'use strict';
// Walks back through the recording: who wrote this value, and where did that value come from?
// Every answer is a list of stops. A stop is { event, kind, made, place? }.
//   kind  how the value got here: given, copied, returned, made, never, start, filled, library, outside, long_ago
//   made  true if the value was really made here, and not only passed on
const { KIND } = require('./recording');
const { variables, sizeOf } = require('./dwarf');
const source = require('./source');
const { LOAD, STORE, BLOCK, ENTER, LEAVE, PRINT, COPY, FROM } = KIND;

const MATH = /[-+*/%^~?|]|<<|>>|&\s*\w+\s*[-+*/]/;
const NOT_CALLS = new Set(['sizeof', 'if', 'return', 'while', 'for', 'switch']);

class Trail {
  constructor(journey) { this.j = journey; this.r = journey.rec; }

  callsOpenAt(i) {
    const out = [];
    for (let c = this.j.callOf[i]; c >= 0; c = this.j.calls[c].parent) out.unshift(this.j.calls[c]);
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
    while (q >= 0) {
      const k = kind[q];
      if (callOf[q] !== c) {
        if (callOf[q] >= 0 && k === LEAVE && back < 0 && calls[callOf[q]].parent === c) { back = callOf[q]; q = calls[back].at - 1; out.push({ call: back }); continue; }
        q--; continue;
      }
      if (k === STORE || k === ENTER) break;
      if (k === LOAD) { if (this.j.at(q).line !== line) break; out.push({ event: q }); }
      q--;
    }
    return out;
  }

  // Follow the value at address a back while it is only passed on.
  who(a, before, depth = 0) {
    if (depth > 40) return [];
    const { j, r } = this, w = j.lastWrite(a, before), block = j.blockAt(a, before);
    if (block && w < block.at) return [{ event: block.at, kind: 'never', made: true }];
    const v = j.variableAt(a, this.callsOpenAt(before));
    if (v && v.call && !v.call.cut && w < v.call.at && !this.isParameter(v)) return [{ event: v.call.at, kind: 'never', made: true, name: v.name, place: { file: v.call.file, line: this.declared(v) } }];
    if (w < 0) {
      const code = r.oldWriters.get(a);
      if (code) return [{ event: -1, kind: 'long_ago', made: true, place: j.place(code) }];
      if (v && v.die && !r.lost) return [{ event: -1, kind: 'start', made: true, name: v.name, place: { file: j.dwarf.rows(v.die.unit)[0][1], line: v.die.line } }];
      return [];
    }
    if (j.fills && j.fills.has(a) && j.fills.get(a).includes(w)) return [{ event: w, kind: 'filled', made: true, name: j.filledBy.get(w) }];
    if (!r.codes[r.where[w]]) return [{ event: w, kind: 'outside', made: true }];
    if (r.kind[w] === COPY) {
      if (w && r.kind[w - 1] === FROM) { const more = this.who(r.addr[w - 1] + a - r.addr[w], w - 1, depth + 1); return [{ event: w, kind: 'copied', made: !more.length }, ...more]; }
      const p = j.at(w), c = source.callAt(p.file, p.line, j.places[r.where[w]].col);
      return [{ event: w, kind: 'library', made: true, name: c && !j.isOwnFunction(c.name) ? c.name : null }];
    }
    const place = j.places[r.where[w]], call = j.callOf[w] >= 0 ? j.calls[j.callOf[w]] : null, value = r.big(w), size = r.size[w];
    if (!place.line || (call && !place.col)) return this.fromCaller(w, call, value, depth);

    const here = j.at(w), left = x => x.event !== undefined && j.at(x.event).line === here.line && j.places[r.where[x.event]].col < place.col;      // in a->b = c, reading a is not where the value came from
    const parts = this.reads(w).filter(x => !left(x)), right = source.rightSide(here.file, here.line, place.col).replace(/\[[^[\]]*\]|->/g, ' ');
    let math = MATH.test(right.replace(/\([^()]*\)/g, ' ').replace(/\([^()]*\)/g, ' ').trim().replace(/^[*&-]+/, ''));
    if (/(\+\+|--|[-+*/%&|^]=)/.test(source.line(here.file, here.line).slice(Math.max(0, place.col - 1), place.col + 2))) math = true;
    const first = parts[0], library = this.libraryIn(right, call);
    if (first && first.call !== undefined && library) return [{ event: w, kind: 'library_gave', made: true, name: library }];                          // our function was only its helper (bsearch, qsort)
    if (first && first.call !== undefined && !math) return [{ event: w, kind: 'returned', made: false, call: first.call }, ...this.returned(first.call, w, size, value, depth, a - r.addr[w])];
    if (first && !math && r.big(first.event) === value) return [{ event: w, kind: 'copied', made: false }, ...this.who(r.addr[first.event] + a - r.addr[w], first.event, depth + 1)];
    if (math && value === 0n) {                                // 0 came out of a calculation: go on with the part that is 0
      for (const x of parts) {
        if (x.call !== undefined) { if (right.includes('*')) return [{ event: w, kind: 'made', made: false }, ...this.returned(x.call, w, size, 0n, depth + 1)]; continue; }
        if (r.big(x.event) === 0n && j.at(x.event).line === here.line) { const more = this.who(r.addr[x.event], x.event, depth + 1); return [{ event: w, kind: 'made', made: false }, ...(more.length ? more : [{ event: x.event, kind: 'made', made: true }])]; }
      }
    }
    return [{ event: w, kind: library && !parts.length ? 'library_gave' : 'made', made: true, name: library }];
  }
  isParameter(v) { return variables(v.call.die).some(x => x.parameter && x.name === v.name); }
  declared(v) { const d = variables(v.call.die).find(x => x.name === v.name && x.local && v.call.frame + x.die.frame === v.addr); return d ? d.die.line : v.call.line; }

  // The value is an argument: go to the line that called the function.
  fromCaller(w, call, value, depth) {
    const { j, r } = this, { callOf } = j;
    if (!call || call.parent < 0) return [{ event: w, kind: 'outside', made: true }];
    const up = this.reads(call.at, call.parent).filter(x => x.event !== undefined).map(x => x.event), site = up.length ? up[0] : call.at;
    const given = up.slice().reverse(), same = given.filter(x => r.big(x) === value);
    const stop = { event: site, kind: 'given', made: !same.length, call: call.id };
    if (!same.length) return [stop];
    const stores = [];                                         // the arguments are stored one after the other at the start of the function
    for (let e = call.at; e < Math.min(r.n, call.at + 60); e++) if (r.kind[e] === STORE && callOf[e] === call.id && !j.places[r.where[e]].col) stores.push(e);
    const mine = given[stores.indexOf(w)], from = stores.length === given.length && same.includes(mine) ? mine : same[same.length - 1];
    return [stop, ...this.who(r.addr[from], from, depth + 1)];
  }

  // The value came out of a function: go on at its last return.
  // inside: which byte of the value do we follow? A small struct is given back as one big value.
  returned(id, w, size, value, depth = 0, inside = 0) {
    const { j, r } = this, { callOf, calls } = j, call = calls[id], end = call.end < 0 ? w : call.end;
    let q = end - 1;
    while (q > call.at && !(callOf[q] === id && (r.kind[q] === LOAD || r.kind[q] === BLOCK || r.kind[q] === STORE))) q--;
    const mask = size < 8 ? (1n << BigInt(8 * size)) - 1n : ~0n;
    if (r.kind[q] === LOAD && (value === null || BigInt.asUintN(64, r.big(q) & mask) === value) && !this.returnsMath(q)) { const more = this.who(r.addr[q] + inside, q, depth + 1); return more.length ? more : [{ event: q, kind: 'made', made: true }]; }
    if (value === 0n || value === null) {                      // for example: return n * fact(n - 1), and fact gave 0
      const at = j.at(q), kids = [];
      if (/\breturn\b.*\*/.test(source.line(at.file, at.line))) for (let c = id + 1; c < calls.length && calls[c].at < end; c++) if (calls[c].parent === id && calls[c].end >= 0) kids.push(c);
      if (kids.length) return [{ event: q, kind: 'made', made: false }, ...this.returned(kids[kids.length - 1], w, size, value, depth + 1)];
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
    return names.some(n => this.j.isOwnFunction(n) || locals.some(v => v.name === n) || this.j.dwarf.units.some(u => u.globals && u.globals.some(g => g.name === n))) ? null : names[0];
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
      const w = j.lastWrite(r.addr[x], x), old = r.oldWriters.get(r.addr[x]), place = w >= 0 ? (r.codes[r.where[w]] ? j.at(w) : null) : old ? j.place(old) : null;
      if (!place || !place.line || place.line === at.line) continue;
      const key = place.file + ':' + place.line;
      if (!out.has(key)) out.set(key, { event: w, kind: 'part', made: false, name: j.nameOf(x), place: w < 0 ? place : undefined });
    }
    return [...out.values()].slice(0, 4);
  }

  // Which check or loop decided that this line runs?
  decided(i) {
    if (i < 0) return [];
    const { j } = this, at = j.at(i), text = source.line(at.file, at.line), out = [];
    let mine = source.indent(text);
    for (let k = at.line - 1; k > Math.max(0, at.line - 80); k--) {
      const t = source.line(at.file, k), d = source.indent(t);
      if (!t.trim() || d >= mine || /^\s*[{}#]/.test(t) && !/^\s*}\s*else/.test(t)) continue;
      if (/^\s*(?:}\s*)?(?:else\s+)?(?:if|while|for|switch|else)\b/.test(t)) { out.push(k); break; }
      if (!d) break;
      mine = d;
    }
    if (!out.length) {
      const done = j.loops.filter(l => l.call === j.callOf[i] && j.steps[l.rounds[l.rounds.length - 1]].event < i && l.line !== at.line);
      if (done.length) out.push(done[done.length - 1].line);
    }
    return out.map(k => ({ event: this.lastEventOn(j.callOf[i], at.file, k, i), kind: 'decided', made: false, place: { file: at.file, line: k } }));
  }
  lastEventOn(call, file, line, before) {
    const { j } = this;
    for (let s = j.stepOf[before] >= 0 ? j.stepOf[before] : j.steps.length - 1; s >= 0 && s >= (call >= 0 ? j.calls[call].first : 0); s--) if (j.steps[s].call === call && j.steps[s].line === line && j.steps[s].file === file) return j.steps[s].event;
    return -1;
  }

  // Does this address belong to the program itself, and not to the C library?
  isOurs(a) {
    const { j, r } = this;
    if (a >= r.base && a < r.base + j.elf.end) return true;
    const b = j.blockAt(a);
    if (b) return b.place.own;
    return j.calls.some(c => c.frame && a <= c.frame && a > c.frame - (1 << 20));
  }
}

module.exports = { Trail, PRINT, sizeOf };
