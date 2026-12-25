'use strict';
// Answers the questions of the screen: what is at step 17, who set this value, what are the rounds of this loop?
// The browser page and VS Code ask the same questions. Every answer is plain data (text and numbers), never HTML.
const fs = require('fs');
const path = require('path');
const { KIND } = require('./recording');
const { Picture, quote } = require('./picture');
const { Story, short } = require('./story');
const { Trail } = require('./trail');
const { typeOf, sizeOf, variables, typeInside: inside } = require('./dwarf');
const { Why, printed } = require('./why');
const { idle } = require('./not-run');
const { talk } = require('./tape/why-words');
const { plain } = require('./values');
const source = require('./source');
const words = require('./words');
const { STORE, COPY, LOAD } = KIND;

const QUESTIONS = ['start', 'step', 'kids', 'labels', 'file', 'rounds', 'who', 'history', 'find', 'time', 'nearest', 'why'];

class View {
  /** @param {{about: any, card: any, journey: import('./journey').Journey | null, stdout: string, folder: string}} run */
  constructor(run) {
    this.run = run; this.j = run.journey; this.card = run.card;
    if (!this.j) return;
    this.story = new Story(this.j, run.card, run.about);
    this.trail = new Trail(this.j);
    this.fileOf = new Map([...this.j.files].map(f => [this.short(f), f]));
    this.counts = new Map(); this.stepsIn = new Map();         // how often did a line run? If it only goes on after a call, it is still the same time
    for (const s of this.j.steps) {
      let m = this.counts.get(s.file);
      if (!m) this.counts.set(s.file, m = new Map());
      const by = s.back >= 0 ? this.j.steps[this.j.calls[s.back].by] : null, goesOn = by && by.line === s.line && by.file === s.file;
      m.set(s.line, (m.get(s.line) || 0) + (goesOn ? 0 : 1)); this.stepsIn.set(s.file, (this.stepsIn.get(s.file) || 0) + 1);
    }
    this.born = this.stepOfPlace(run.card.born);
  }
  ask(question, p = {}) { if (!QUESTIONS.includes(question)) throw new Error('unknown question'); if (!this.j && question !== 'start') return null; return this[question](p); }
  short(file) { const f = path.relative(this.run.about.root, file); return f.startsWith('..') ? file : f; }
  step_(n) { n = Math.floor(Number(n)); if (!(n >= 0 && n < this.j.steps.length)) throw new Error('there is no such step'); return n; }

  // ---------------------------------------------------------------- the whole run

  start() {
    const { run, card, j } = this, { about } = run, place = p => p && { ...p, file: this.short(p.file) };
    const out = {
      name: about.name, args: about.args, date: about.date, seconds: about.seconds, folder: about.root, expected: card.expected, output: run.stdout.slice(0, 20000), build: run.build || '',
      card: { ...card, sources: undefined, stopped: place(card.stopped), born: place(card.born), chain: (card.chain || []).map(place), more: (card.more || []).map(place), notes: (card.notes || []).map(place), warnings: (card.warnings || []).map(place), path: (card.path || []).map(place), leaks: card.leaks && { ...card.leaks, places: card.leaks.places.map(place) } },
    };
    out.compare = this.compared();
    if (!j) return { ...out, steps: 0, files: card.stopped ? [{ name: this.short(card.stopped.file), lines: source.lines(card.stopped.file).length, steps: 0 }] : [], text: card.stopped ? source.lines(card.stopped.file) : [] };
    const lost = j.rec.lost, stop = card.stopped ? card.stopped.step : -1;
    return {
      ...out, steps: j.steps.length, calls: j.calls.filter(c => c.own).length, loops: j.loops.length, lost: lost > 0, threads: j.rec.threads > 1, why: true, first: stop >= 0 ? stop : 0, stop, born: this.born,
      files: [...this.counts.keys()].map(f => ({ name: this.short(f), lines: source.lines(f).length, steps: this.stepsIn.get(f) })),
    };
  }
  // Was this run compared with another one? Then both runs know the result.
  compared() { try { return JSON.parse(fs.readFileSync(path.join(this.run.folder, 'compare.json'), 'utf8')); } catch { return null; } }
  stepOfPlace(p) {
    if (!p || !this.j) return -1;
    const known = [...(this.card.chain || []), ...(this.card.more || [])].find(c => c.file === p.file && c.line === p.line && c.step >= 0);
    return known ? known.step : this.j.steps.findLastIndex(s => s.file === p.file && s.line === p.line);
  }

  // ---------------------------------------------------------------- one step

  step({ n }) {
    n = this.step_(n);
    const { j, story } = this, s = j.steps[n], old = new Map(), writes = story.writes(n), boxes = j.calls[s.call].plus ? story.boxes(n, new Picture(j, story.startOf(n), true)) : null, before = new Picture(j, n, true);
    for (const w of writes) { const t = j.rec.kind[w.event] === STORE ? story.typeAt(w.event) : null; if (t && sizeOf(t) <= 8) old.set(w.addr, before.value(w.addr, t, w.name)); }
    const picture = new Picture(j, n), changes = boxes ? story.changes(n, boxes, picture) : [], say = story.tell(n, old, picture, changes), data = picture.make(), t = j.rec.thread[s.event];
    if (j.stacks.filter(Boolean).length > 1) say.unshift(t ? `Thread ${t + 1}: ` : 'Main thread: ');
    return { n, thread: t, call: s.call, fn: j.calls[s.call].fn, file: this.short(s.file), line: s.line, say, data, notes: this.notes(n, picture, changes), loops: this.loops(n), way: this.way(s.call), over: this.over(n, 1), overBack: this.over(n, -1), printed: this.printed(n), stop: !!this.card.stopped && this.card.stopped.step === n };
  }

  // The notes beside the lines: only this call, and only the current round of every loop.
  notes(n, picture, changes) {
    const { story } = this, loops = story.loopsAt(n), out = {};
    let q = n;
    for (let k = 0; q >= 0 && k < 400; k++) {
      const s = this.j.steps[q];
      if (!out[s.line]) { const t = story.note(q, q === n ? picture : null, q === n ? changes : this.changesAt(q)); if (t.length) out[s.line] = t; }
      const p = story.prev[q];
      if (p < 0) break;
      const out_ = loops.find(l => p >= l.rounds[0] && p < l.rounds[Math.max(0, story.roundOf(l, n))]);                   // an older round of this loop: jump over it
      q = out_ ? story.prev[out_.rounds[0]] : p;
      if (out_) loops.splice(0, loops.indexOf(out_) + 1);
    }
    return out;
  }
  // C++: the changes of an older step. For the picture we must go back in time, so we only do it for the steps nearby.
  changesAt(q) {
    const { j, story } = this;
    if (!j.calls[j.steps[q].call].plus) return [];
    this.changed = this.changed || new Map();
    if (!this.changed.has(q)) { if (this.changed.size > 5000) this.changed.clear(); const b = story.boxes(q, new Picture(j, story.startOf(q), true)); this.changed.set(q, b.size || story.boxes(q, new Picture(j, q)).size ? story.changes(q, b, new Picture(j, q)) : []); }
    return this.changed.get(q);
  }
  loops(n) {
    const { story } = this;
    return story.loopsAt(n).slice(0, 6).map(l => { const k = story.roundOf(l, n), count = story.count(l); return { id: l.id, line: this.lineOfLoop(l), file: this.short(l.file), round: k, count, done: k >= count, back: l.rounds[Math.max(0, k - 1)], next: l.rounds[Math.min(l.rounds.length - 1, k + 1)], cut: !!this.j.calls[l.call].cut }; });
  }
  lineOfLoop(l) { const s = this.story.statementOf(l); return s && s.kind === 'do' ? require('./syntax').lineOf(l.file, s.from) : l.line; }

  // The calls from main() down to this one. A very deep one is cut in the middle: null stands for the gap.
  way(id) { const out = []; for (let c = id; c >= 0; c = this.j.calls[c].parent) if (!this.j.isPlus(this.j.calls[c])) out.push(c); out.reverse(); return out.length > 70 ? [...out.slice(0, 8), null, ...out.slice(-50)] : out; }

  // One step on, but without the inside of the functions that this line calls.
  over(n, d) {
    const { story, j } = this, m = (d > 0 ? story.next : story.prev)[n];
    if (m >= 0) return m;
    return d > 0 ? Math.min(j.steps.length - 1, n + 1) : Math.max(0, j.calls[j.steps[n].call].by);
  }

  // What the program printed up to this step (the last part of it).
  printed(n) {
    const { j } = this, end = j.eventsOf(n).at(-1), list = j.prints;
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] <= end) lo = m + 1; else hi = m; }
    let text = '', q = lo - 1, fresh = 0;
    for (; q >= 0 && text.length < 1500; q--) { const t = j.rec.text(list[q]); if (j.stepOf[list[q]] === n) fresh += t.length; text = t + text; }
    return { text, more: q >= 0, fresh };
  }

  // ---------------------------------------------------------------- the path: all calls as a tree

  kids({ id }) {
    const { j, story } = this, all = [];
    if (id === undefined || id < 0) { for (const c of j.calls) if (c.parent < 0 && !j.isPlus(c)) all.push(c); else if (c.own && c.host < 0 && c.parent >= 0) all.push(c); } else for (const c of story.kidsOf(Number(id))) all.push(c);
    const seen = new Map(), out = [];
    for (const c of all) {
      let g = seen.get(c.fn);
      if (!g) { seen.set(c.fn, g = { fn: c.fn, ids: [], count: 0, own: c.own }); out.push(g); }
      g.count++; if (g.ids.length < 50000) g.ids.push(c.id);
    }
    return out;
  }
  labels({ ids }) {
    const { j, story, card } = this, open = card.status === 'ok' || !card.stopped ? null : this.openAtStop();
    this.known = this.known || new Map();
    const list = ids.slice(0, 300).map(Number).filter(id => j.calls[id]), todo = [];
    for (const id of list) if (!this.known.has(id)) { const c = j.calls[id]; todo.push([c.at, id, 'args']); if (c.end >= 0) todo.push([c.end, id, 'back']); this.known.set(id, { args: '', back: '' }); }
    todo.sort((a, b) => a[0] - b[0]);                          // in the order of time, because then the memory only has to go forward once
    for (const [event, id, what] of todo) {
      const c = j.calls[id], picture = Picture.atEvent(j, event, c.host >= 0 ? c.host : c.parent), text = v => v.text.replace(/^→ /, '');
      if (what === 'args') this.known.get(id).args = c.fn === 'main' ? '' : story.argsOf(c, picture).map(text).join(', '); else { const v = story.resultOf(c, picture); this.known.get(id).back = v ? text(v) : ''; }
    }
    return list.map(id => { const c = j.calls[id]; return { id, fn: c.fn, ...this.known.get(id), kids: story.kidCount[id], step: c.first >= 0 ? c.first : c.by, stop: !!open && open.has(id), born: this.born >= 0 && j.steps[this.born].call === id }; });
  }
  openAtStop() { if (!this.openCalls) { this.openCalls = new Set(); const s = this.card.stopped.step; if (s >= 0) for (let c = this.j.steps[s].call; c >= 0; c = this.j.calls[c].parent) this.openCalls.add(c); } return this.openCalls; }

  // ---------------------------------------------------------------- code

  file({ name }) {
    const file = this.fileOf.get(name);
    if (!file) throw new Error('this file does not belong to the run');
    return { name, lines: source.lines(file), counts: Object.fromEntries(this.counts.get(file) || []), idle: this.idle(file) };
  }
  idle(file) { this.idle_ = this.idle_ || new Map(); if (!this.idle_.has(file)) this.idle_.set(file, idle(this.j, file, this.counts.get(file) || new Map())); return this.idle_.get(file); }
  // The step on this line that is next to step n: first later, then earlier.
  nearest({ name, line, n }) {
    const file = this.fileOf.get(name), { steps } = this.j;
    for (let i = n + 1; i < steps.length; i++) if (steps[i].line === line && steps[i].file === file) return { n: i };
    for (let i = 0; i <= n; i++) if (steps[i].line === line && steps[i].file === file) return { n: i };
    return { n: -1 };
  }

  // ---------------------------------------------------------------- rounds of a loop

  rounds({ id, from = 0, count = 40 }) {
    const { j, story } = this, loop = j.loops[id];
    if (!loop) throw new Error('there is no such loop');
    const total = story.count(loop), statement = story.statementOf(loop), rows = [], order = [], see = (name, first) => { if (!order.includes(name)) { if (first) order.unshift(name); else order.push(name); } };
    from = Math.max(0, Math.min(from, total - 1)); count = Math.min(100, count);
    const own = new Set();                                     // the variables of the loop line itself, like i. They come first
    if (statement && statement.kind !== 'do' && loop.rounds.length > 1) for (const n of loop.rounds.slice(0, 3)) for (const w of story.writes(n)) if (j.steps[n].line === loop.line) own.add(w.name);
    for (let k = from; k < Math.min(total, from + count); k++) {
      const values = {}, begin = loop.rounds[k], end = k + 1 < loop.rounds.length ? loop.rounds[k + 1] : story.endOfLoop(loop) + 1;
      for (const e of j.eventsOf(begin)) if (j.rec.kind[e] === LOAD || j.rec.kind[e] === STORE) { const name = j.nameOf(e); if (own.has(name) || (!own.size && statement && statement.kind === 'while' && /^\w+$/.test(name) && j.places[j.rec.where[e]].line === loop.line)) { const v = story.value(e); if (v) { values[name] = v.text.replace(/^→ /, ''); see(name, true); } } }
      let n = begin, seen = 0, last = begin;
      const arrays = new Map();                                // arrays that an inner loop changes: we show them as they are after this round
      for (; n >= 0 && n < end && seen < 300; n = story.next[n], seen++) {
        last = n;
        const inner = this.innerLoop(loop, n);
        if (inner) {
          for (const w of story.writes(n)) {
            const m = /^(\w+)\s*\[/.exec(w.name);
            if (m) arrays.set(m[1], w); else if (j.steps[n].line !== inner.line && this.livesOutside(loop, w.name)) { const v = story.value(w.event); if (v) { values[w.name] = v.text.replace(/^→ /, ''); see(w.name); } }
          }
          continue;
        }
        const c = n === begin && statement && statement.kind !== 'do' ? null : story.check(n);
        if (c && c.s.kind === 'if' && c.ok !== null) { const name = short(require('./syntax').textOf(c.s, c.s.cond), 40) + ' ?'; values[name] = c.ok; see(name); }
        for (const w of story.writes(n)) { if (own.has(w.name)) continue; const v = j.rec.kind[w.event] === COPY ? null : story.value(w.event); values[w.name] = v ? v.text.replace(/^→ /, '') : 'changed'; see(w.name); }
        const p = story.prints(n).out;
        if (p) { values.prints = quote(short((values.prints ? values.prints.slice(1, -1) : '') + p, 40)); see('prints'); }
      }
      if (arrays.size && end - begin < 20000) { const picture = new Picture(j, last); for (const name of arrays.keys()) { const t = this.wholeArray(picture, name); if (t) { values[name] = t; see(name); } } }
      rows.push({ k, step: begin, values });
    }
    return { id, line: this.lineOfLoop(loop), file: this.short(loop.file), total, from, columns: order.slice(0, 12), rows, ended: story.ended(loop), last: loop.rounds[loop.rounds.length - 1] };
  }

  innerLoop(loop, n) { const l = this.story.loopsAt(n)[0]; return l && l !== loop && l.rounds[0] > loop.rounds[0] ? l : null; }
  livesOutside(loop, name) {                                   // is this variable older than the loop?
    const c = this.j.calls[loop.call], v = c.die && variables(c.die).find(x => x.name === name);
    return !v || v.parameter || v.die.line < loop.line;
  }
  wholeArray(picture, name) {
    const f = picture.frame('', picture.varsOf(picture.open[0], picture.codeOf(0)).concat(picture.globals()), 0, []).arrays.find(a => a.names.includes(name));
    return f && f.count <= 12 && f.cells.length ? `[${f.cells.map(c => (c.kind === 'unset' ? '–' : c.text)).join(', ')}]` : null;
  }

  // ---------------------------------------------------------------- who set this value, and all its values

  who({ addr, size, n }) {
    n = this.step_(n); addr = Number(addr); size = Math.max(1, Math.min(4096, Number(size) || 1));
    const { j, trail } = this, end = Math.max(j.endOf(n), ...j.eventsOf(n)) + 1;
    let at = addr, w = -1;
    for (let a = addr; a < addr + size; a++) { const x = j.lastWrite(a, end); if (x > w) { w = x; at = a; } }
    const way = trail.who(at, end), stops = way.map(s => this.stop(s)).filter(Boolean), made = way.find(s => s.made) || way.at(-1);
    const parts = made && made.event >= 0 ? trail.parts(made.event).map(s => this.stop(s)).filter(Boolean) : [];
    return { step: w >= 0 ? this.stepNear(w) : -1, stops, parts, lost: !way.length, never: !!made && made.kind === 'never' };
  }
  stop(s) {
    const { j } = this, p = s.place && s.place.line ? s.place : s.event >= 0 ? j.at(s.event) : null;
    if (!p || !p.line) return null;
    const store = s.event >= 0 && j.rec.kind[s.event] === STORE && j.places[j.rec.where[s.event]].col, v = store ? this.story.value(s.event) : null;
    return { file: this.short(p.file), line: p.line, text: source.line(p.file, p.line).trim(), why: words.stop({ ...s, fn: s.call !== undefined ? j.calls[s.call].fn : '' }, store ? j.nameOf(s.event) : s.name, v ? v.text : undefined), made: !!s.made, step: s.event >= 0 ? this.stepNear(s.event) : -1 };
  }
  stepNear(e) { const { stepOf, rec } = this.j; for (let q = e; q < Math.min(rec.n, e + 50); q++) if (stepOf[q] >= 0) return stepOf[q]; for (let q = e; q >= 0; q--) if (stepOf[q] >= 0) return stepOf[q]; return -1; }

  // All values that this place in memory had, while the variable or the memory block lived.
  history({ addr, size, n }) {
    n = this.step_(n); addr = Number(addr); size = Math.max(1, Math.min(4096, Number(size) || 1));
    const { j, story } = this, r = j.rec, end = j.endOf(n), open = [], out = [];
    for (let c = j.steps[n].call; c >= 0; c = j.calls[c].parent) open.push(j.calls[c]);
    open.reverse();
    const v = j.variableAt(addr, open), b = v ? null : j.blockAt(addr, end + 1), from = v && v.call ? v.call.at : b ? b.at : 0, to = v && v.call && v.call.end >= 0 ? v.call.end : b && b.freed >= 0 ? b.freed : r.n - 1;
    let type = v ? inside(v.type, addr - v.addr, size) : null;
    for (let e = from; e <= to; e++) {
      const k = r.kind[e];
      if ((k !== STORE && k !== COPY) || r.addr[e] >= addr + size || r.addr[e] + r.length(e) <= addr) continue;
      let text = '…';
      if (k === STORE && r.addr[e] === addr && Math.min(8, r.size[e]) === size) { const own = j.places[r.where[e]].col ? story.typeAt(e) : null; type = type || own; const x = story.value(e, null, type || own || undefined); if (x) text = x.text; } else if (k === COPY && type && type.tag !== 'struct' && type.tag !== 'array' && r.addr[e] <= addr && r.addr[e] + r.length(e) >= addr + size) { const x = plain(r.bytes(e).subarray(addr - r.addr[e], addr - r.addr[e] + size), type); if (typeof x !== 'object') text = String(x); }
      out.push({ step: this.stepNear(e), text, thread: r.thread[e] || undefined });
    }
    const now = out.findLastIndex(x => x.step <= n), first = Math.max(0, Math.min(now - 40, out.length - 80));
    return { total: out.length, first, now: now - first, list: out.slice(first, first + 80) };
  }

  // ---------------------------------------------------------------- search

  find({ text }) {
    const { j, story } = this, q = String(text).trim(), low = q.toLowerCase(), groups = [];
    if (!q) return groups;
    const names = new Map();
    for (const c of j.calls) if (c.own && c.fn.toLowerCase().includes(low)) { const g = names.get(c.fn); if (g) g.count++; else names.set(c.fn, { count: 1, call: c }); }
    if (names.size) groups.push({ title: 'Functions', items: [...names].slice(0, 12).map(([fn, g]) => ({ step: g.call.first >= 0 ? g.call.first : g.call.by, text: fn + '()', note: g.count === 1 ? 'called once' : `called ${g.count} times`, place: `${this.short(g.call.file)}:${g.call.line}` })) });
    const wanted = value(q);
    if (wanted) {
      const items = [];
      for (let e = 0; e < j.rec.n && items.length < 30; e++) if (j.rec.kind[e] === STORE && j.stepOf[e] >= 0 && j.places[j.rec.where[e]].col && wanted(j.rec, e)) { const v = story.value(e), name = j.nameOf(e); if (v && (v.text === q || v.text === `'${q}'`) && name) { const s = j.steps[j.stepOf[e]]; items.push({ step: j.stepOf[e], text: `${name} = ${v.text}`, note: `step ${j.stepOf[e] + 1}`, place: `${this.short(s.file)}:${s.line}` }); } }
      if (items.length) groups.push({ title: 'Became this value', items });
    }
    const lines = [], first = new Map();
    j.steps.forEach((s, i) => { const k = s.file + ':' + s.line; if (!first.has(k)) first.set(k, i); });
    for (const [f, m] of this.counts) { const all = source.lines(f); for (const [l, times] of [...m].sort((a, b) => a[0] - b[0])) if (lines.length < 40 && (all[l - 1] || '').toLowerCase().includes(low)) lines.push({ step: first.get(f + ':' + l), text: all[l - 1].trim(), note: `ran ${times === 1 ? 'once' : times + ' times'}`, place: `${this.short(f)}:${l}` }); }
    if (lines.length) groups.push({ title: 'Lines that ran', items: lines });
    const prints = [];
    for (const i of j.prints) { if (prints.length >= 20) break; const t = j.rec.text(i); if (t.toLowerCase().includes(low)) { const s = j.stepOf[i] >= 0 ? j.steps[j.stepOf[i]] : null; prints.push({ step: this.stepNear(i), text: short(quote(t), 80), note: 'printed', place: s ? `${this.short(s.file)}:${s.line}` : '' }); } }
    if (prints.length) groups.push({ title: 'Printed', items: prints });
    return groups;
  }

  // ---------------------------------------------------------------- this is wrong. Why?

  /** The same questions as for the other languages, see engine/tape/view.js. addr, n and bytes: a value on the screen */
  why(q) {
    this.why_ = this.why_ || new Why(this);
    const from = this.whyFrom(q), { answers = [] } = q;
    return from.none ? { title: from.none, notes: from.notes || [], groups: [], way: [], place: null, done: true, lost: false, asked: 0 } : { ...talk(this.why_.ask({ ...from, answers: answers.map(String) })), from };
  }
  whyFrom({ end = false, at = -1, size = 1, step = -1, text = '', addr, bytes = 0, n = -1, name = '', line = 0 }) {
    const { card } = this, number = (x, d) => (Number.isFinite(Number(x)) ? Math.floor(Number(x)) : d);
    if (name) { const file = this.fileOf.get(name); return file ? { file, line: number(line, 0), n: n >= 0 ? this.step_(n) : -1 } : { none: 'This file does not belong to the run' }; }
    if (addr !== undefined) return { addr: Number(addr), bytes: Math.max(0, Math.min(4096, number(bytes, 0))), n: this.step_(n) };
    if (text) { const all = printed(this).text, k = number(at, -1) >= 0 && all.startsWith(String(text), number(at, -1)) ? number(at, -1) : all.lastIndexOf(String(text)); return k < 0 ? { none: 'The program did not print this text' } : { at: k, size: String(text).length }; }
    if (end) return { at: printed(this).text.length, size: 1 };
    if (number(at, -1) >= 0) return { at: number(at, -1), size: Math.max(1, number(size, 1)) };
    if (number(step, -1) >= 0) return { step: this.step_(step) };
    if (card.status === 'wrong_output') { const a = printed(this).text, b = String(card.expected || ''); let k = 0; while (k < a.length && a[k] === b[k]) k++; if (k < b.length || k < a.length) return { at: k, size: 1 }; }
    if (card.stopped && card.stopped.step >= 0 && card.status !== 'ok') return { step: card.stopped.step };
    return { none: 'What is wrong?', notes: ['This program ended without an error. Mark the wrong part of the output, or a wrong value. Is something missing at the end of the output? Then ask about its end.'] };
  }

  // ---------------------------------------------------------------- the time line

  // The whole run in `width` columns: how deep, and in which function.
  time({ width = 600 }) {
    const { j } = this, n = j.steps.length, w = Math.max(1, Math.min(2000, Math.floor(width), n)), depth = new Array(w).fill(0), fn = new Array(w).fill(-1), prints = [], names = [], number = new Map();
    for (let i = 0; i < n; i++) {
      const c = j.calls[j.steps[i].call], x = Math.floor(i * w / n);
      if (c.depth + 1 > depth[x]) { depth[x] = c.depth + 1; let k = number.get(c.fn); if (k === undefined) { number.set(c.fn, k = names.length); names.push(c.fn); } fn[x] = k; }
    }
    let last = -1;
    for (const i of j.prints) { const s = j.stepOf[i]; if (s < 0) continue; const x = Math.floor(s * w / n); if (x !== last) prints.push(last = x); }
    return { width: w, depth, fn, names: names.slice(0, 200), prints, max: Math.max(1, ...depth) };
  }
}

// A quick test before the slow one: can this event hold the value that a person typed?
function value(q) {
  if (/^-?\d+$/.test(q)) { const v = BigInt(q); return (r, e) => { const s = 8 * Math.min(8, r.size[e]); return BigInt.asUintN(s, r.big(e)) === BigInt.asUintN(s, v); }; }
  if (/^-?\d+\.\d+$/.test(q)) return (r, e) => r.size[e] >= 4;
  if (/^NULL$/i.test(q)) return (r, e) => r.size[e] === 8 && !r.lo[e] && !r.hi[e];
  if (/^'?.'?$/.test(q) && q.length !== 2) return (r, e) => r.size[e] === 1;
  return null;
}

/** The view of an opened run: C and C++ here, the languages with objects in engine/tape */
const viewOf = run => (run.about.language ? new (require('./tape/view').TapeView)(run) : new View(run));

module.exports = { View, viewOf };
