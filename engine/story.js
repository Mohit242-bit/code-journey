'use strict';
// Tells every step in one simple sentence, and gives the short notes that stand beside the code.
// Only rules, no AI. Every word comes from the recording or from the source line. What we do not know is not said.
// A sentence is a list of parts: a text, or [kind, text] with kind 'code', 'yes', 'no', 'bad'.
const { KIND } = require('./recording');
const { typeOf, sizeOf, nameOf, variables, isChar } = require('./dwarf');
const { plain, typeAt, bitField } = require('./values');
const { quote } = require('./picture');
const { isSecret } = require('./secrets');
const { boxOf, contents, textOf: textOfBox, LISTS } = require('./plus');
const { shortOf } = require('./trail');
const words = require('./words');
const { statementOn, conditionAround, position, inside, textOf } = require('./syntax');
const source = require('./source');
const { LOAD, STORE, BLOCK, ENTER, LEAVE, ALLOC, PRINT, COPY } = KIND;

const code = t => ['code', t];
const NAME = new RegExp('^\\*?' + source.PATH + '$');

class Story {
  /** @param {import('./journey').Journey} j  @param {object} card  @param {object} about */
  constructor(j, card, about) {
    this.j = j; this.card = card; this.about = about;
    const n = j.steps.length, calls = j.calls.length, last = new Int32Array(calls).fill(-1);
    this.next = new Int32Array(n).fill(-1); this.prev = new Int32Array(n).fill(-1);              // the next and the last step of the same call
    for (let i = 0; i < n; i++) { const c = j.steps[i].call; if (last[c] >= 0) { this.next[last[c]] = i; this.prev[i] = last[c]; } last[c] = i; }
    this.firstKid = new Int32Array(calls).fill(-1); this.nextKid = new Int32Array(calls).fill(-1); this.kidCount = new Int32Array(calls);
    const lastKid = new Int32Array(calls).fill(-1);
    for (const c of j.calls) { const up = c.own || !j.isPlus(c) ? c.host >= 0 ? c.host : c.parent : -1; if (up >= 0) { if (lastKid[up] < 0) this.firstKid[up] = c.id; else this.nextKid[lastKid[up]] = c.id; lastKid[up] = c.id; this.kidCount[up]++; } }
    this.types = new Map(); this.results = new Map(); this.argsKnown = new Map(); this.outcomes = new Map();
  }
  text(n) { const s = this.j.steps[n]; return source.line(s.file, s.line); }
  *kidsOf(id) { for (let k = this.firstKid[id]; k >= 0; k = this.nextKid[k]) yield this.j.calls[k]; }
  callsOf(n) {                                                 // our functions that this step calls
    const out = [], id = this.j.steps[n].call, stop = this.next[n] >= 0 ? this.j.steps[this.next[n]].event : Infinity;
    let k = this.firstKid[id];
    if (this.kidCount[id] > 64) { let lo = id + 1, hi = this.j.calls.length; const from = this.j.steps[n].event; while (lo < hi) { const m = (lo + hi) >> 1; if (this.j.calls[m].at < from) lo = m + 1; else hi = m; } k = lo; while (k < this.j.calls.length && this.j.calls[k].parent !== id) { if (this.j.calls[k].at >= stop) return out; k++; } if (k >= this.j.calls.length) k = -1; }
    for (; k >= 0 && this.j.calls[k].at < stop; k = this.nextKid[k]) if (this.j.calls[k].by === n) out.push(this.j.calls[k]);
    return out;
  }

  // ---------------------------------------------------------------- values

  typeAt(e) { const w = this.j.rec.where[e]; if (!this.types.has(w)) this.types.set(w, typeAt(this.j, e)); return this.types.get(w); }

  /** The value of one event. With a picture we can also say what a pointer points to at that moment. */
  value(e, picture, type = this.typeAt(e), name = this.j.nameOf(e)) {
    const r = this.j.rec, size = Math.min(8, r.size[e]), b = Buffer.alloc(8), bits = bitField(this.j, e);
    if (bits) return bits.value === null ? null : { text: bits.value, kind: 'plain' };
    b.writeUInt32LE(r.lo[e], 0); b.writeUInt32LE(r.hi[e], 4);
    if (!type || (type.tag === 'pointer' ? size !== 8 : type.size !== size)) return size === 8 || !type ? (r.big(e) < 1n << 32n ? { text: String(r.big(e)), kind: 'plain' } : null) : null;
    if (type.tag !== 'pointer' && type.tag !== 'base' && type.tag !== 'enum') return null;
    if (isChar(type) && isSecret(name, '')) return { text: '• (hidden)', kind: 'plain' };
    const v = plain(b.subarray(0, size), type);
    if (v && typeof v === 'object') return 'pointer' in v ? (picture ? picture.pointer(v.pointer, type, name) : this.pointer(v.pointer, type, name, e)) : { text: v.name || v.text, kind: 'plain' };
    return { text: String(v), kind: 'plain' };
  }
  // A pointer without looking into the memory: only what cannot have changed.
  pointer(p, type, name, e) {
    const { j } = this;
    if (!p) return { text: 'NULL', kind: 'null' };
    const to = typeOf(type), f = p - j.rec.base;
    if (isChar(to)) for (const x of j.elf.fixed) if (f >= x.addr && f < x.addr + x.size) {
      const from = x.offset + f - x.addr, end = x.bytes.indexOf(0, from), t = x.bytes.toString('utf8', from, Math.min(end, from + 60));
      return { text: isSecret(name, t) ? '•••••• (hidden)' : quote(t, end > from + 60), kind: 'text' };
    }
    const open = [];
    for (let c = j.callOf[e], q = 0; c >= 0 && q < 200; c = j.calls[c].parent, q++) open.unshift(j.calls[c]);
    const v = j.variableAt(p, [...j.openElsewhere(e), ...open]);
    if (v && v.type && v.type.tag === 'array' && p !== v.addr) return { text: `→ ${v.name}[${Math.floor((p - v.addr) / sizeOf(typeOf(v.type)))}]`, kind: 'pointer' };
    if (v) return { text: `→ ${v.name}`, kind: 'pointer' };
    if (to && to.tag === 'function_type') { const g = j.dwarf.place(f + 1); if (g.fn) return { text: `→ ${g.fn}()`, kind: 'pointer' }; }
    const block = j.blockAt(p, e + 1);
    if (block && block.freed >= 0 && block.freed < e) return { text: '→ memory that was given back', kind: 'null' };
    return { text: isChar(to) ? '→ a text' : to && to.name ? `→ ${/^[aeio]/.test(to.name) ? 'an' : 'a'} ${nameOf(to)}` : '→ …', kind: 'pointer' };
  }

  /** What a function got: [{name, text}] */
  argsOf(call, picture) {
    if (!picture && this.argsKnown.has(call.id)) return this.argsKnown.get(call.id);
    const { j } = this, r = j.rec, out = [];
    if (call.die && call.frame) {
      const all = variables(call.die).filter(v => v.parameter && v.local), found = new Map();
      for (let e = call.at + 1, n = 0; e < r.n && n < 4 * all.length + 12 && found.size < all.length; e++, n++) {
        if (r.thread[e] !== call.thread) { n--; if (e > call.at + 5000) break; continue; }
        if (r.kind[e] === ENTER || r.kind[e] === LEAVE || (r.kind[e] === LOAD && j.places[r.where[e]].line)) break;
        if (r.kind[e] === STORE) { const v = all.find(x => call.frame + x.die.frame === r.addr[e]); if (v && !found.has(v.name)) found.set(v.name, e); }
      }
      for (const v of all) {
        const e = found.get(v.name);
        if (e === undefined) { if (v.type && v.type.tag === 'struct') out.push({ name: v.name, text: `{${nameOf(v.type)}}`, kind: 'plain' }); continue; }
        const x = this.argument(e, picture, v);
        if (x) out.push({ name: v.name, text: x.text, kind: x.kind });
      }
    }
    if (!picture) this.argsKnown.set(call.id, out);
    return out;
  }

  argument(e, picture, v) {
    if (v.type.tag !== 'reference') return this.value(e, picture, v.type, v.name);
    const to = typeOf(v.type), p = this.j.rec.number(e);
    return picture && to && p ? picture.value(p, to, v.name, 1) : null;      // a reference: people want to see the value behind it
  }
  /** What a function gave back, or null if it gave nothing or if we do not know it. */
  resultOf(call, picture) {
    if (!picture && this.results.has(call.id)) return this.results.get(call.id);
    const found = this.findResult(call, picture);
    if (!picture) this.results.set(call.id, found);
    return found;
  }
  findResult(call, picture) {
    const { j } = this, r = j.rec, type = call.die && typeOf(call.die);
    if (call.end < 0 || call.left || !type || call.last < 0) return null;
    let n = call.last, m = null;
    for (let q = 0; q < 3 && n >= 0 && !m; q++) { m = /\breturn\b\s*(.*?)\s*;/.exec(this.text(n)); if (!m) n = this.prev[n]; }
    if (m) {
      const events = j.eventsOf(n).filter(e => e < call.end), expr = m[1].replace(/^\((.*)\)$/, '$1').trim(), kept = events.filter(e => r.kind[e] === STORE && j.places[r.where[e]].col && /^return\b/.test(source.line(j.places[r.where[e]].file, j.places[r.where[e]].line).slice(j.places[r.where[e]].col - 1))).pop();
      if (kept !== undefined) { const x = this.value(kept, picture, type, ''); if (x) return x; }
      if (/^(-?\d+|'.'|[A-Z][A-Z0-9_]*|"[^"]*"|true|false)$/.test(expr)) return { text: expr, kind: expr === 'NULL' ? 'null' : 'plain' };
      if (NAME.test(expr)) { const e = events.filter(x => r.kind[x] === LOAD && j.nameOf(x).replace(/\s/g, '') === expr.replace(/\s/g, '')).pop(); if (e !== undefined && Math.min(8, r.size[e]) === sizeOf(type)) { const x = this.value(e, picture, type, expr); if (x) return x; } }
    }
    for (let e = call.end + 1; e < Math.min(r.n, call.end + 40); e++) {                     // x = f(...): the next write of the caller holds the result
      if (r.thread[e] !== call.thread || r.kind[e] === BLOCK || r.kind[e] === KIND.LINE) continue;
      if (r.kind[e] !== STORE || j.callOf[e] !== call.parent) { if (r.kind[e] === LOAD && j.callOf[e] === call.parent) continue; break; }
      const p = j.places[r.where[e]], right = source.rightSide(p.file, p.line, p.col).trim();
      if (new RegExp(`^(?:\\w+(?:\\[\\w+\\])*(?:\\.|->|::))*${shortOf(call).replace(/[^\w]/g, '\\$&')}\\s*\\([^()]*(\\([^()]*\\)[^()]*)*\\)$`).test(right) && Math.min(8, r.size[e]) === sizeOf(type)) return this.value(e, picture, type, j.nameOf(e));
      break;
    }
    return null;
  }

  // ---------------------------------------------------------------- checks: if, while, for

  positionOf(n) {
    const { j } = this, s = j.steps[n];
    for (let e = s.event; e < Math.min(j.rec.n, s.event + 12); e++) { const p = j.places[j.rec.where[e]]; if (j.stepOf[e] === n && p.line === s.line && p.col) return position(s.file, s.line, p.col); }
    return position(s.file, s.line, 1 + source.indent(this.text(n)));
  }
  /** The check in this step and its answer. ok: true, false, or null if the program never came to an answer.
   *  @returns {{s: any, ok: boolean|null, to: number, loop: boolean}|null}   to: the step after it */
  check(n) {
    if (this.outcomes.has(n)) return this.outcomes.get(n);
    if (this.outcomes.size > 50000) this.outcomes.clear();
    const found = this.findCheck(n);
    this.outcomes.set(n, found);
    return found;
  }
  /** given: we know already which statement it is. There can be more than one in a line: for (…) if (…) */
  findCheck(n, given = null) {
    const { j } = this, step = j.steps[n];
    let s = statementOn(step.file, step.line);
    const here = this.positionOf(n);
    if (given) s = given; else if (!s || !(inside(s.head, here) || here < s.head[0])) s = s && inside(s.body, here) && s.kind !== 'do' ? null : s && inside(s.head, here) ? s : conditionAround(step.file, step.line, 1 + source.indent(this.text(n)));
    if (!s) return null;
    const loop = s.kind !== 'if' && s.kind !== 'switch', answer = (ok, to = -1) => ({ s, ok, to, loop });
    let ok = null;
    for (const e of j.eventsOf(n)) { const p = j.places[j.rec.where[e]]; if (!p.line || !p.col || p.file !== step.file) continue; const pos = position(p.file, p.line, p.col); if (inside(s.body, pos) && s.kind !== 'do') ok = true; else if (inside(s.other, pos)) ok = false; }
    if (ok !== null) return answer(ok, this.next[n]);
    let m = this.next[n];
    if (loop && m >= 0 && j.steps[m].line === step.line && s.kind !== 'do') return answer(true, m);
    for (let q = 0; q < 20 && m >= 0 && j.steps[m].line !== step.line && inside(s.head, this.positionOf(m)); q++) m = this.next[m];
    if (m < 0) { const c = j.calls[step.call]; return answer(c.end >= 0 && !c.left ? false : null); }
    return answer(inside(s.body, this.positionOf(m)), m);
  }

  // The condition with the values that were read: "a[j] > a[j + 1]" -> "5 > 2"
  filled(text, n, picture) {
    const { j } = this, r = j.rec, reads = new Map(), notes = [], end = j.endOf(n);
    for (const e of j.eventsOf(n)) if (r.kind[e] === LOAD && e <= end) reads.set(j.nameOf(e).replace(/\s/g, ''), e);
    let same = true;
    if (j.calls[j.steps[n].call].plus && picture) text = text.replace(new RegExp('(' + source.PATH + ')\\s*(?:\\.|->)\\s*(size|length|empty)\\s*\\(\\s*\\)', 'g'), (all, path, what) => { const x = picture.look(path), c = x && this.sizeOfBox(x, picture); if (c === null || c === undefined) return all; same = false; return what === 'empty' ? String(!c) : String(c); });
    const out = text.replace(new RegExp('(?<!::)\\b' + source.PATH + '(?!\\s*(?:\\(|::))', 'g'), w => {
      let e = reads.get(w.replace(/\s/g, ''));
      if (e !== undefined && j.calls[j.steps[n].call].plus && !this.value(e)) e = undefined;                     // a reference: the program read where the value lies
      if (e === undefined) {
        const x = picture && j.calls[j.steps[n].call].plus ? picture.look(w) : null, v = x && ((boxOf(x.type) && boxOf(x.type) !== 'closed') || x.type.tag === 'base' || x.type.tag === 'enum') ? picture.value(x.addr, x.type, w, 1) : null;
        if (!v || v.kind === 'unset' || v.kind === 'unknown' || v.text.length > 40) return w;
        if (v.kind === 'pointer' || v.kind === 'null') { notes.push(`${w} ${v.text}`); return w; }
        same = false;
        return v.text;
      }
      const v = this.value(e, picture);
      if (!v) return w;
      if (v.kind === 'pointer' || v.kind === 'text') { notes.push(v.kind === 'text' ? `${w} = ${v.text}` : `${w} ${v.text}`); return w; }
      same = false;
      return v.text;
    });
    return { text: same ? null : out, notes };
  }

  sizeOfBox(x, picture) { const b = boxOf(x.type), t = b === 'string' || b === 'view' ? textOfBox(picture.memory, x.addr, x.type) : null; return t ? t.length : LISTS.has(b) ? contents(picture.memory, x.addr, x.type, 0).count : null; }

  // ---------------------------------------------------------------- C++: lists, texts and maps

  /** The values of all containers, texts and objects that this line names. We ask before and after the step, and compare. */
  boxes(n, picture) {
    const { j } = this, s = j.steps[n], c = picture.open[0], out = new Map();
    if (!c || !c.plus || c.id !== s.call) return out;
    const text = statementText(s.file, s.line).replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\bauto\s*(?:const\s*)?&*\s*\[/g, 'auto ( ');
    for (const m of text.matchAll(new RegExp(source.PATH, 'g'))) {
      const parts = m[0].replace(/\s/g, '').split(/(?=->|\.|\[)/);
      for (let k = 1; k <= parts.length && out.size < 8; k++) {
        const name = parts.slice(0, k).join('');
        if (out.has(name)) continue;
        const x = picture.look(name);
        if (!x) break;
        const box = boxOf(x.type), object = x.type.tag === 'struct' && !box;
        if (box === 'closed' || (!box && !object && !x.type.smart && !(k === 1 && this.isNew(name, n)))) continue;
        if (object && !this.isNew(name, n) && !new RegExp(`(^|[^\\w.>])${name}\\s*=[^=]`).test(text)) continue;
        const v = picture.value(x.addr, x.type, name), all = LISTS.has(box) ? contents(picture.memory, x.addr, x.type, 200) : null;
        out.set(name, { ...x, name, text: v.text, kind: v.kind, count: all ? all.count : null, list: all && all.items.length > 5 ? all.items.map(i => this.itemText(picture, i)) : null });
      }
    }
    return out;
  }
  /** The first step of the statement: a line with a call in it has more than one step. */
  startOf(n) {
    const { steps } = this.j;
    for (let q = this.prev[n]; q >= 0 && steps[n].back >= 0 && steps[q].line === steps[n].line && steps[q].file === steps[n].file; q = this.prev[n]) n = q;
    return n;
  }
  itemText(picture, i) { const t = x => picture.value(x.addr, x.type, '', 1).text; return i.key ? `${t(i.key)}: ${t(i)}` : t(i); }
  /** What did the library functions of this line change? [{ name, was, now }] */
  changes(n, before, picture) {
    const s = this.j.steps[n], c = this.j.calls[s.call], out = [], given = c.first === n && c.die ? variables(c.die).filter(v => v.parameter).map(v => v.name) : [], told = this.writes(n).map(w => w.name.replace(/\s/g, ''));
    for (const now of this.boxes(n, picture).values()) {
      const was = before.get(now.name);
      if (now.kind === 'unset' || now.kind === 'unknown' || given.includes(now.name.split(/->|\.|\[/)[0]) || told.some(t => t === now.name || (t.startsWith(now.name) && /^(->|\.|\[)/.test(t.slice(now.name.length)))) || out.some(x => now.name.startsWith(x.name) && /^(->|\.|\[)/.test(now.name.slice(x.name.length)))) continue;
      const same = was && was.text === now.text && was.count === now.count && String(was.list) === String(now.list) && was.addr === now.addr;
      if (!same || (this.isNew(now.name, n) && (!was || was.kind === 'unset'))) out.push({ name: now.name, was: was && was.addr === now.addr && was.kind !== 'unset' && was.kind !== 'unknown' && !this.isNew(now.name, n) ? was : null, now });
    }
    return out;
  }
  tellChange(say, { name, was, now }) {
    if (now.text === 'empty' && now.kind === 'null') { say(code(name), was ? ' is empty now.' : ' begins empty.'); return; }
    if (now.kind === 'pointer' || now.kind === 'null') { say(code(name), was ? ' now points to ' : ' points to ', code(now.kind === 'null' && now.text === 'NULL' ? 'nothing (NULL)' : plainPointer(now.text)), '.'); return; }
    if (now.count !== null && now.count > 5 && was && was.count !== null) {
      if (now.count === was.count + 1 && String(now.list.slice(0, -1)) === String(was.list || [])) { say(code(name), ` has ${now.count} values now. The last one is `, code(short(now.list[now.list.length - 1], 60)), '.'); return; }
      if (now.count === was.count && was.list) {
        const other = now.list.map((x, i) => (x === was.list[i] ? -1 : i)).filter(i => i >= 0);
        if (other.length && other.length < 3) { say(code(name), ' changes: ', ...list(other.map(i => code(/^\{/.test(now.text) ? short(now.list[i], 60) : `[${i}] = ${short(now.list[i], 60)}`))), '.'); return; }
        if (other.length) { say(code(name), ' is now ', code(short(now.text, 110)), `. ${other.length} of its ${now.count} values changed.`); return; }
      }
      say(code(name), ` had ${was.count} ${was.count === 1 ? 'value' : 'values'}, now it has ${now.count}: `, code(short(now.text, 110)), '.'); return;
    }
    if (now.count === 0 && was && was.count) { say(code(name), ' is empty now.'); return; }
    if (now.count === 0) { say(code(name), ' begins empty.'); return; }
    if (was && was.count === null && now.count === null) { say(code(name), ' changes from ', code(short(was.text, 90)), ' to ', code(short(now.text, 110)), '.'); return; }
    say(code(name), ' is now ', code(short(now.text, 110)), now.count > 5 ? `, ${now.count} values.` : '.');
  }

  // ---------------------------------------------------------------- loops

  /** All loops around step n, the inner one first. */
  loopsAt(n) {
    const { j } = this;
    if (!this.byCall) { this.byCall = new Map(); for (const l of j.loops) { const a = this.byCall.get(l.call); if (a) a.push(l); else this.byCall.set(l.call, [l]); } }
    const list = this.byCall.get(j.steps[n].call) || [], out = [];
    for (let i = list.length - 1; i >= 0; i--) if (list[i].rounds[0] <= n && n <= this.endOfLoop(list[i])) out.push(list[i]);
    return out.sort((a, b) => b.rounds[0] - a.rounds[0]);
  }
  /** The statement of a loop. A do-loop is found by the line where its rounds begin. */
  statementOf(loop) {
    if (loop.statement === undefined) {
      let s = statementOn(loop.file, loop.line);
      if (s && (s.kind === 'if' || s.kind === 'switch')) s = null;
      const pos = position(loop.file, loop.line, 1 + source.indent(source.line(loop.file, loop.line)));
      for (let k = loop.line - 1; !s && k > Math.max(0, loop.line - 40); k--) { const x = statementOn(loop.file, k); if (x && x.kind === 'do' && inside(x.body, pos)) s = x; }
      loop.statement = s;
    }
    return loop.statement;
  }
  /** Did the loop end because its check was false? Then the last entry in "rounds" is that check, and not a round. */
  ended(loop) {
    if (loop.ended === undefined) { const s = this.statementOf(loop), c = s && s.kind !== 'do' ? this.check(loop.rounds[loop.rounds.length - 1]) : null; loop.ended = !!c && c.ok === false; }
    return loop.ended;
  }
  count(loop) { return loop.rounds.length - (this.ended(loop) ? 1 : 0); }
  endOfLoop(loop) {
    if (loop.last === undefined) {
      const { j } = this, s = this.statementOf(loop);
      let n = loop.rounds[loop.rounds.length - 1];
      if (!this.ended(loop)) for (let m = this.next[n]; m >= 0 && (s ? this.positionOf(m) >= s.from && this.positionOf(m) < s.end : j.steps[m].line >= loop.line && source.indent(this.text(m)) > source.indent(source.line(loop.file, loop.line))); m = this.next[m]) n = m;
      loop.last = n;
    }
    return loop.last;
  }
  roundOf(loop, n) { let lo = 0, hi = loop.rounds.length; while (lo < hi) { const m = (lo + hi) >> 1; if (loop.rounds[m] <= n) lo = m + 1; else hi = m; } return lo - 1; }

  // ---------------------------------------------------------------- what changed

  /** Everything that a step wrote: [{name, event, first, addr}]. "first" is the first write to this place in the step. */
  writes(n) {
    const { j } = this, r = j.rec, out = new Map(), c = j.calls[j.steps[n].call];
    for (const e of j.eventsOf(n)) {
      if (r.kind[e] !== STORE && r.kind[e] !== COPY) continue;
      const p = j.places[r.where[e]], a = r.addr[e];
      if (!p.line || !p.col) continue;                         // arguments: they are told when the function starts
      if (c.plus && c.frame && a < c.frame && a > c.frame - (1 << 20)) { const v = j.variableAt(a, [c]); if (!v || v.type.tag === 'reference') continue; }      // a helper variable of the compiler, or a reference that gets its target
      let name = j.nameOf(e);
      if (c.plus) {
        if (/^(new|delete|this|operator)$/.test(name)) continue;
        const v = j.variableAt(a, [c]);
        if (v && v.call && (boxOf(v.type) || v.type.smart)) continue;                      // the containers are told by changes()
        if (v && v.call && a === v.addr && v.name !== name && !/[[.>]/.test(name)) name = v.name;
        else if (v && v.call && a === v.addr && /\w\.\w+$/.test(name) && !name.startsWith(v.name)) name = v.name;
      }
      if (r.kind[e] === COPY || !NAME.test(name) || /^return$/.test(name)) {
        const open = [];
        for (let q = c.id, k = 0; q >= 0 && k < 50; q = j.calls[q].parent, k++) open.unshift(j.calls[q]);
        const v = j.variableAt(a, open);
        if (v && a === v.addr) name = v.name; else if (r.kind[e] === COPY && c.plus) name = NAME.test(name) ? name : ''; else if (r.kind[e] === COPY) name = source.filledArgument(p.file, p.line, p.col, 0); else if (!v) continue;
        if (r.kind[e] === COPY && !NAME.test(name)) { if (!v) continue; name = v.name; }
      }
      if (/^return$/.test(name) || !name) continue;
      const old = out.get(a);
      if (old) old.event = e; else out.set(a, { name, event: e, first: e, addr: a });
    }
    return [...out.values()];
  }
  prints(n) { const { j } = this, out = [], errors = []; for (const e of j.eventsOf(n)) if (j.rec.kind[e] === PRINT) (j.rec.isError(e) ? errors : out).push(j.rec.text(e)); return { out: out.join(''), errors: errors.join('') }; }

  /** The short note beside a line of code. */
  note(n, picture, changes = []) {
    const { j } = this, out = [], c = this.check(n);
    for (const w of this.writes(n).slice(0, 3)) { const v = j.rec.kind[w.event] === COPY ? null : this.value(w.event, picture); if (v) out.push({ text: v.kind === 'pointer' ? `${w.name} ${v.text}` : `${w.name} = ${v.text}` }); }
    if (c && c.ok !== null && c.s.kind === 'if') { const f = this.filled(textOf(c.s, c.s.cond), n, picture), t = f.text || f.notes[0] || ''; out.push({ text: t.length < 60 ? t : '', answer: c.ok }); }
    for (const x of changes.slice(0, 2)) out.push({ text: short(x.now.kind === 'pointer' || x.now.kind === 'null' ? `${x.name} ${x.now.text}` : `${x.name} = ${x.now.text}`, 70) });
    for (const x of j.steps[n].throws || []) out.push({ text: `throws ${words.thrown(x).type}` });
    const p = this.prints(n);
    if (p.out || p.errors) out.push({ text: 'prints ' + short(quote(p.out || p.errors), 50) });
    return out;
  }

  // ---------------------------------------------------------------- the sentence

  /** @param {number} n  @param {Map<number, {text: string, kind: string}>} old  the values before this step, by address  @param {import('./picture').Picture} picture  after this step */
  tell(n, old, picture, changes = []) {
    const { j, card } = this, s = j.steps[n], call = j.calls[s.call], out = [], say = (...x) => { if (out.length) out.push(' '); out.push(...x); };
    if (card.stopped && card.stopped.step === n && card.status !== 'ok' && card.status !== 'waits_for_input') this.tellStop(say, picture);
    if (s.catches) { const x = words.thrown(s.catches); say('The exception ', code(x.type), ' is caught here', ...(x.text ? [': ', code(short(x.text, 110))] : []), '.'); }
    if (s.back >= 0) { const b = j.calls[s.back], v = this.resultOf(b, picture); if (b.own) say(code(nameOfCall(b)), ...(v ? [' gave back ', code(plainPointer(v.text)), '.'] : [' is finished.'])); }
    if (call.first === n) {
      const args = this.argsOf(call, picture), words = call.fn === 'main' ? (this.about.args || []).map(a => quote(a)) : [];
      if (call.cut) say('The recording begins here, in the middle of ', code(call.fn), '. The steps before were not kept.');
      else if (call.fn === 'main') say(code('main'), ...(words.length ? [` starts with the ${words.length === 1 ? 'word' : 'words'} `, code(words.join(' ')), '.'] : [' starts.']));
      else if (call.fn === 'before main') say('Before ', code('main'), ' starts, the global variables get their values.');
      else if (call.own) {
        const self = args.find(a => a.name === 'this'), rest = args.filter(a => a !== self);
        say(code(nameOfCall(call)), ' starts', ...(rest.length ? [' with ', ...list(rest.slice(0, 5).map(a => code(pair(a)))), rest.length > 5 ? ' and more.' : '.'] : ['.']));
        if (self && self.kind === 'pointer' && !/^→ (0x|…|\d|struct$)/.test(self.text)) say('It works on ', code(plainPointer(self.text)), '.');
      }
      if (this.startsOnly(n)) return out;
    }
    const at = out.length, text = this.text(n).trim(), writes = this.writes(n), calls = this.callsOf(n).filter(c => c.own), c = this.check(n), prints = this.prints(n);
    // if (x) y = 3; on one line: first the check, then what happened
    const each = c && c.s.each ? c.s.each.names : [], later = c && (!c.loop || (call.plus && c.ok)) && writes.concat(prints.out ? [{ event: j.eventsOf(n).at(-1) }] : []).some(w => { const p = j.places[j.rec.where[w.event]]; return p.file === s.file && (inside(c.s.body, position(p.file, p.line, p.col)) || inside(c.s.other, position(p.file, p.line, p.col))); }) || (c && c.s.each && c.ok);
    if (later && !calls.length) this.tellCheck(say, c, n, picture);
    const wrote = writes.filter(w => !each.includes(w.name));
    for (const w of wrote.slice(0, 3)) this.tellWrite(say, w, n, old, picture);
    if (wrote.length > 3) say(`${wrote.length - 3} more values changed.`);
    for (const x of changes.filter(x => !each.includes(x.name.split(/->|\.|\[/)[0])).slice(0, 3)) this.tellChange(say, x);
    if (prints.out) say('It prints ', code(short(quote(prints.out), 90)), '.');
    if (prints.errors) say('It prints an error message: ', code(short(quote(prints.errors), 90)), '.');
    for (const x of s.throws || []) if (!(card.stopped && card.stopped.step === n)) { const t = words.thrown(x); say(...(x.lib >= 0 ? [code(shortOf(j.calls[x.lib]) + '()')] : ['It']), ' throws an exception, ', code(t.type), ...(t.text ? [': ', code(short(t.text, 110))] : []), '.'); }
    if (s.freed && !(call.plus && !/\b(free|delete)\b/.test(text))) { const b = j.blockAt(s.freed, picture.end + 2), m = /\bfree\s*\(\s*([^()]*)\)|\bdelete\s*(?:\[\s*\])?\s*([\w.>-]+)/.exec(text); say('It gives back the memory', ...(m ? [' that ', code((m[1] || m[2]).trim()), ' points to'] : []), b ? ` (${bytes(b.size)}).` : '.'); }
    if (calls.length && !(c && c.ok !== null && c.to >= 0 && !c.loop && c.s.kind === 'if' && !/\(/.test(textOf(c.s, c.s.cond)))) {
      const k = calls[0], args = this.argsOf(k, picture).filter(a => a.name !== 'this');
      say('It calls ', code(nameOfCall(k)), ...(args.length ? [' with ', ...list(args.slice(0, 4).map(a => code(pair(a))))] : []), calls.length > 1 ? `, and then ${calls.length === 2 ? nameOfCall(calls[1]) : calls.length - 1 + ' more'}.` : '.');
    } else if (c && !(later && !calls.length)) this.tellCheck(say, c, n, picture);
    if (out.length > at) return out;
    const m = /\breturn\b\s*(.*?)\s*;/.exec(text);
    if (m) { const v = this.resultOf(call, picture), up = call.host >= 0 ? j.calls[call.host] : null; if (call.end >= 0 && !call.left && (this.next[n] < 0 || v)) say(code(nameOfCall(call)), ...(m[1] && v ? [' gives back ', code(plainPointer(v.text))] : [' ends']), ...(up && up.own ? [', and we go back to ', code(nameOfCall(up)), '.'] : ['.'])); if (out.length > at) return out; }
    if (/^(}\s*)?break\s*;/.test(text)) { say('It leaves the loop or the switch here.'); return out; }
    if (/^continue\s*;/.test(text)) { say('It goes on with the next round.'); return out; }
    const reads = this.reads(n, picture);
    if (out.length && card.stopped && card.stopped.step === n && card.status !== 'ok') return out;                 // the failure says it already
    say('This line runs: ', code(short(text.replace(/;$/, ''), 90)), '.', ...(reads.length ? [' Here ', ...list(reads.map(x => code(x))), '.'] : []));
    return out;
  }
  startsOnly(n) { const { j } = this; for (const e of j.eventsOf(n)) if (j.places[j.rec.where[e]].line && j.rec.kind[e] !== BLOCK) return false; return true; }
  reads(n, picture) {
    const { j } = this, out = new Map();
    for (const e of j.eventsOf(n)) if (j.rec.kind[e] === LOAD) { const name = j.nameOf(e), v = NAME.test(name) ? this.value(e, picture) : null; if (v) out.set(name, v.kind === 'pointer' ? `${name} ${v.text}` : `${name} = ${v.text}`); }
    return [...out.values()].slice(0, 3);
  }

  tellStop(say, picture) {
    const { card } = this, b = card.bad[0];
    void picture;
    if (card.status === 'crash') say(['bad', 'The program stops here'], `: ${card.why}.`);
    else if (card.status === 'never_ends' || card.status === 'not_finished') say(['bad', card.status === 'never_ends' ? 'This loop never ends.' : 'This loop did not end.']);
    else if (card.status === 'still_waits') say(['bad', 'The program still waits here'], '.');
    else if (card.status === 'too_much_memory') say(['bad', 'The program was stopped here'], `: ${card.why.replace(', so I stopped it', '')}.`);
    else if (card.status === 'too_big') say(['bad', 'A number is out of range here'], `: ${card.why}. The program goes on with a wrong number.`);
    else if (card.status === 'wrong_output') say(['bad', 'The wrong result comes out here'], `: ${card.why}.`);
    else if (card.status === 'not_there') say(['bad', 'Something is used that is not there'], `: ${card.why}.`);
    else if (card.status === 'used_before_set') say(['bad', 'A value is used that was never set'], '.');
    else say(['bad', 'The program stops itself here'], '.');
    if (b && b.value && card.status !== 'wrong_output') say(code(b.name), ' is ', code(plainPointer(b.value)), b.note ? ` and ${b.note}.` : '.');
  }
  tellWrite(say, w, n, old, picture) {
    const { j } = this, r = j.rec;
    let v = null;
    if (r.kind[w.event] === COPY) { const x = picture.open.length ? j.variableAt(w.addr, picture.stack) : null; if (x && x.addr === w.addr) v = picture.value(x.addr, x.type, x.name); else { const t = picture.memory.text(w.addr, 60); v = t && /^[\x20-\x7e\n\t]+$/.test(t.text) && !isSecret(w.name, t.text) ? { text: quote(t.text, t.open), kind: 'text' } : null; } } else v = this.value(w.event, picture);
    if (!v) { say(code(w.name), ' changes.'); return; }
    v = { ...v, text: short(v.text, 110) };
    const before = this.isNew(w.name, n) ? null : old.get(w.addr), alloc = this.allocIn(n);
    if (v.kind === 'pointer' && alloc && r.number(w.event) === alloc.addr) { say(code(w.name), ' now points to ', bytes(alloc.size), ' of new memory.'); return; }
    if (v.kind === 'pointer') { say(code(w.name), ' now points to ', code(plainPointer(v.text)), '.'); return; }
    if (before && before.kind !== 'unset' && before.kind !== 'unknown' && before.text !== v.text) say(code(w.name), before.kind === 'pointer' ? ' pointed to ' : ' changes from ', code(plainPointer(before.text)), before.kind === 'pointer' ? '. Now it is ' : ' to ', code(v.text), '.');
    else if (before && before.text === v.text) say(code(w.name), ' stays ', code(v.text), '.');
    else say(code(w.name), ' is now ', code(v.text), '.');
  }
  // Does the variable begin on this line? In "for (int i = 0; …; i++)" it only begins in the first round.
  isNew(name, n) {
    const s = this.j.steps[n], c = this.j.calls[s.call];
    if (!c.die || !variables(c.die).some(v => v.name === name && v.die.line === s.line)) return false;
    return !this.loopsAt(n).some(l => l.line === s.line && l.rounds[0] < n);
  }
  allocIn(n) { const { j } = this, { thread, kind } = j.rec; for (let e = j.steps[n].event, t = thread[e], end = j.endOf(n); e <= end; e++) if (kind[e] === ALLOC && thread[e] === t) return { addr: j.rec.addr[e], size: j.rec.number(e) }; return null; }

  tellCheck(say, c, n, picture) {
    const { j } = this, text = textOf(c.s, c.s.cond), f = this.filled(text, n, picture), shown = short(text, 90);
    if (c.s.kind === 'switch') { const to = c.to >= 0 ? this.labelOf(c) : null; say('It looks at ', code(shown), ...(f.text ? [': ', code(f.text)] : []), ...(to ? [', and goes to ', code(to), '.'] : ['.'])); return; }
    const loop = c.loop ? this.loopsAt(n).find(l => l.rounds.includes(n)) || null : null;
    if (c.s.each) {                                            // for (auto &x : list)
      if (!c.ok) { say(loop ? `The loop is finished after ${times(this.count(loop))}.` : 'The loop has nothing to do: there is no value.'); return; }
      const now = c.s.each.names.map(x => this.variable(picture, x, c.to)).filter(Boolean), total = loop ? this.count(loop) : 0;
      say(`Round ${loop ? this.roundOf(loop, n) + 1 : 1}${loop && this.ended(loop) ? ` of ${total}` : ''} begins`, ...(now.length ? [': ', ...list(now.map(x => code(pair(x))))] : []), '.');
      return;
    }
    if (c.s.kind === 'each') { if (loop && c.ok !== null) say(c.ok ? `Round ${this.roundOf(loop, n) + 1} begins.` : `The loop is finished after ${times(this.count(loop))}.`); else say('The loop begins.'); return; }
    if (c.loop && !text) { say(loop ? `Round ${this.roundOf(loop, n) + 1} begins.` : 'The loop begins. It has no end of its own.'); return; }
    const values = f.text && f.text !== text ? [' ', code(short(f.text, 90))] : f.notes.length ? [' ', code(short(f.notes[0], 60))] : [];
    if (c.ok === null) { say('It checks ', code(shown), '.', ...values, ...(values.length ? ['.'] : [])); return; }
    if (!c.loop) { say('Is ', code(shown), ' true?', ...values, ...(values.length ? [': '] : [' ']), [c.ok ? 'yes' : 'no', c.ok ? 'yes' : 'no'], '.'); return; }
    if (!loop) { say('Is ', code(shown), ' true?', ...values, ...(values.length ? [': '] : [' ']), [c.ok ? 'yes' : 'no', c.ok ? 'yes' : 'no'], c.ok ? ', the loop goes on.' : ', so the loop does not go on.'); return; }
    const total = this.count(loop), cut = j.calls[loop.call].cut, k = this.roundOf(loop, n) + (c.s.kind === 'do' ? 2 : 1);
    say('Is ', code(shown), ' true?', ...values, ...(values.length ? [': '] : [' ']), [c.ok ? 'yes' : 'no', c.ok ? 'yes' : 'no'], c.ok ? `, round ${k}${this.ended(loop) ? ' of ' + total : ''} begins.` : `, so the loop ends after ${cut ? 'at least ' : ''}${times(total)}.`);
  }
  // The value of a variable that begins inside the loop or block at step `at`
  variable(picture, name, at) {
    const { j } = this, c = picture.open[0];
    if (!c || !c.die || at < 0) return null;
    const v = picture.varsOf(c, j.codeOfStep(at)).find(x => x.name === name);
    if (!v) return null;
    const x = picture.value(v.addr, v.type, name, 1);
    return x.kind === 'unknown' || x.kind === 'unset' ? null : { name, text: x.text, kind: x.kind };
  }
  labelOf(c) { const { j } = this, s = j.steps[c.to]; for (let k = s.line; k > Math.max(0, s.line - 80); k--) { const m = /^\s*(case\b[^:]*|default)\s*:/.exec(source.line(s.file, k)); if (m && inside(c.s.body, position(s.file, k, 1 + source.indent(source.line(s.file, k))))) return m[1].trim(); } return null; }
}

// "Shop::add". For the functions that make and destroy an object: Shop() and ~Shop()
const nameOfCall = c => c.fn.replace(/^(.*?)(\w+)::\2$/, '$1$2()').replace(/^.*?::~(\w+)$/, '~$1()');
const pair = a => (a.kind === 'pointer' ? `${a.name} ${a.text}` : `${a.name} = ${a.text}`);
const plainPointer = t => t.replace(/^→ /, '');
const times = n => `${n} ${n === 1 ? 'round' : 'rounds'}`;
const bytes = n => `${n} ${n === 1 ? 'byte' : 'bytes'}`;
const short = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
const list = parts => parts.flatMap((p, i) => (i === 0 ? [p] : i === parts.length - 1 ? [' and ', p] : [', ', p]));

// The statement that begins on this line, also if it goes on in the next lines
function statementText(file, line) {
  let t = source.line(file, line).replace(/\/\/.*$/, '');
  for (let k = 1; k < 8 && !/[;{}]\s*$/.test(t) && t.length < 2000; k++) t += ' ' + source.line(file, line + k).replace(/\/\/.*$/, '');
  return t;
}

module.exports = { Story, short, nameOfCall };
