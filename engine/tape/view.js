'use strict';
// Answers the same questions of the screen as engine/view.js, for programs in languages with objects.
const fs = require('fs');
const path = require('path');
const { OP } = require('./read');
const { Data, placeFrom, short, quote, LISTS, BOXED } = require('./data');
const { Trail } = require('./trail');
const { Story } = require('./story');
const words = require('./words');
const { LANGUAGES } = require('./languages');
const { Why, printed } = require('./why');
const { idle } = require('./not-run');
const { talk } = require('./why-words');

const QUESTIONS = ['start', 'step', 'kids', 'labels', 'file', 'rounds', 'who', 'history', 'find', 'time', 'nearest', 'why'];

class TapeView {
  /** @param {{about: any, card: any, journey: import('./play').Play | null, stdout: string, folder: string, build?: string, sources: any}} run */
  constructor(run) {
    this.run = run; this.p = run.journey; this.card = run.card;
    if (!this.p) return;
    const p = this.p;
    this.d = new Data(p, p.lang); this.r = new Trail(p, this.d); this.story = new Story(p, this.d, this.r, run.card, run.about);
    this.counts = new Map(); this.stepsIn = new Map();
    for (const f of p.sites.files) if (f) { this.counts.set(f.path, new Map()); this.stepsIn.set(f.path, 0); }
    const at = new Map();                                      // for (…) x += 1; in one line: the loop and its body are counted alone, and the line shows the bigger number
    for (const s of p.steps) { const m = this.counts.get(s.file); if (!m) continue; const key = s.line + ' ' + s.site + ' ' + s.file, k = (at.get(key) || 0) + (s.how === 'back' ? 0 : 1); at.set(key, k); m.set(s.line, Math.max(m.get(s.line) || 0, k)); this.stepsIn.set(s.file, this.stepsIn.get(s.file) + 1); }
    for (const [f, m] of this.counts) if (!m.size) this.counts.delete(f);
    this.fileOf = new Map([...this.counts.keys()].map(f => [this.short(f), f]));
    this.born = this.stepOfPlace(run.card.born);
  }
  ask(question, q = {}) { if (!QUESTIONS.includes(question)) throw new Error('unknown question'); if (!this.p && question !== 'start') return null; return this[question](q); }
  short(file) { const f = path.relative(this.run.about.root, file); return f.startsWith('..') ? file : f; }
  words_() { return LANGUAGES[this.run.about.language].words.none; }
  step_(n) { n = Math.floor(Number(n)); if (!(n >= 0 && n < this.p.steps.length)) throw new Error('there is no such step'); return n; }
  lines(file) { const f = this.p && this.p.sites.files.find(x => x && x.path === file); return f ? f.lines : (this.run.sources[file] || '').split('\n'); }

  start() {
    const { run, card, p } = this, { about } = run, place = x => x && { ...x, file: this.short(x.file) };
    const out = {
      name: about.name, args: about.args, date: about.date, seconds: about.seconds, folder: about.root, expected: card.expected, output: run.stdout.slice(0, 20000), build: run.build || '', language: about.language, nothing: this.words_(),
      card: { ...card, sources: undefined, stopped: place(card.stopped), born: place(card.born), chain: (card.chain || []).map(place), more: (card.more || []).map(place), notes: (card.notes || []).map(place), warnings: (card.warnings || []).map(place), path: [], leaks: null }, compare: null,
    };
    if (!p || !p.steps.length) return { ...out, steps: 0, files: card.stopped ? [{ name: this.short(card.stopped.file), lines: this.lines(card.stopped.file).length, steps: 0 }] : [], text: card.stopped ? this.lines(card.stopped.file) : [] };
    const stop = card.stopped ? card.stopped.step : -1;
    return { ...out, why: true, steps: p.steps.length, calls: p.calls.length, loops: p.loops.length, lost: p.rec.lost > 0, threads: p.rec.threads > 1, first: stop >= 0 ? stop : 0, stop, born: this.born, files: [...this.counts.keys()].map(f => ({ name: this.short(f), lines: this.lines(f).length, steps: this.stepsIn.get(f) })) };
  }
  stepOfPlace(x) {
    if (!x || !this.p) return -1;
    const known = [...(this.card.chain || []), ...(this.card.more || [])].find(c => c.file === x.file && c.line === x.line && c.step >= 0);
    return known ? known.step : this.p.steps.findLastIndex(s => s.file === x.file && s.line === x.line);
  }

  // ---------------------------------------------------------------- one step

  step({ n }) {
    n = this.step_(n);
    const { p, story } = this, s = p.steps[n], c = p.calls[s.call], say = story.tell(n);
    if (p.rec.threads > 1) say.unshift(c.thread ? `Thread ${c.thread + 1}: ` : 'Main thread: ');
    const over = d => { const m = (d > 0 ? p.next : p.prev)[n]; return m >= 0 ? m : d > 0 ? Math.min(p.steps.length - 1, n + 1) : Math.max(0, c.by); };
    return { n, thread: c.thread, call: s.call, fn: c.fn, file: this.short(s.file), line: s.line, say, data: this.d.make(n), notes: this.notes(n), loops: this.loops(n), way: this.way(s.call), over: over(1), overBack: over(-1), printed: this.printed(n), stop: !!this.card.stopped && this.card.stopped.step === n };
  }
  notes(n) {                                                   // only this call, and only the current round of every loop
    const { p, story } = this, loops = story.loopsAt(n), out = {}, first = p.calls[p.steps[n].call].first;
    let q = n;
    for (let k = 0; q >= first && q >= 0 && k < 400; k++) {
      const s = p.steps[q];
      if (!out[s.line]) { const t = story.note(q); if (t.length) out[s.line] = t; }
      const b = p.prev[q];
      if (b < 0) break;
      const l = loops.find(x => b >= x.rounds[0] && b < x.rounds[Math.max(0, Math.min(x.rounds.length - 1, story.roundOf(x, n)))]);
      q = l ? p.prev[l.rounds[0]] : b;
      if (l) loops.splice(0, loops.indexOf(l) + 1);
    }
    return out;
  }
  loops(n) { const { story } = this; return story.loopsAt(n).slice(0, 6).map(l => { const k = story.roundOf(l, n), count = l.rounds.length; return { late: l.late, id: l.id, line: l.line, file: this.short(l.file), round: k, count, done: k >= count, back: l.rounds[Math.max(0, k - 1)], next: l.rounds[Math.min(count - 1, k + 1)], cut: false }; }); }
  way(id) { const out = []; for (let c = id; c >= 0; c = this.p.calls[c].parent) out.push(c); out.reverse(); return out.length > 70 ? [...out.slice(0, 8), null, ...out.slice(-50)] : out; }
  printed(n) {
    const { p } = this, end = p.endOf(n), list = p.prints;
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] <= end) lo = m + 1; else hi = m; }
    let text = '', q = lo - 1, fresh = 0;
    for (; q >= 0 && text.length < 1500; q--) { const t = JSON.parse(p.tape.valueAt(list[q])); if (p.stepOf[list[q]] === n) fresh += t.length; text = t + text; }
    return { text, more: q >= 0, fresh };
  }

  // ---------------------------------------------------------------- the path

  kids({ id }) {
    const { p } = this, all = (id === undefined || id < 0 ? p.roots : p.kidsOf[Number(id)] || []).filter(k => !(p.calls[k].module && p.calls[k].first < 0 && !(p.kidsOf[k] || []).length)), /* a .java file has no lines of its own that run */ seen = new Map(), out = [];
    for (const k of all) { const c = p.calls[k]; let g = seen.get(c.fn); if (!g) { seen.set(c.fn, g = { fn: c.fn, ids: [], count: 0, own: true }); out.push(g); } g.count++; if (g.ids.length < 50000) g.ids.push(k); }
    return out;
  }
  labels({ ids }) {
    const { p, story, card } = this, open = new Set();
    if (card.status !== 'ok' && card.stopped && card.stopped.step >= 0) for (let c = p.steps[card.stopped.step].call; c >= 0; c = p.calls[c].parent) open.add(c);
    return ids.slice(0, 300).map(Number).filter(id => p.calls[id]).map(id => {
      const c = p.calls[id], v = c.module || c.yields ? null : story.resultOf(c), none = v && c.back && /^[nU]$/.test(p.raw(c.back.val));
      return { id, fn: c.fn, args: c.module ? '' : short(story.argsOf(c).map(a => a.text).join(', '), 80), back: v && !none ? short(v.text, 60) : '', kids: p.kidsOf[id].length, step: c.first >= 0 ? c.first : Math.max(0, c.by), stop: open.has(id), born: this.born >= 0 && p.steps[this.born].call === id };
    });
  }

  // ---------------------------------------------------------------- code

  file({ name }) { const f = this.fileOf.get(name); if (!f) throw new Error('this file does not belong to the run'); return { name, lines: this.lines(f), counts: Object.fromEntries(this.counts.get(f) || []), idle: idle(this.p.sites, f, this.counts.get(f) || new Map()) }; }
  nearest({ name, line, n }) {
    const f = this.fileOf.get(name), { steps } = this.p;
    for (let i = n + 1; i < steps.length; i++) if (steps[i].line === line && steps[i].file === f) return { n: i };
    for (let i = 0; i <= n; i++) if (steps[i].line === line && steps[i].file === f) return { n: i };
    return { n: -1 };
  }

  // ---------------------------------------------------------------- rounds of a loop

  rounds({ id, from = 0, count = 40 }) {
    const { p, story, d } = this, l = p.loops[id];
    if (!l) throw new Error('there is no such loop');
    const total = l.rounds.length, rows = [], order = [], own = new Set(), see = (name, first) => { if (!order.includes(name)) { if (first) order.splice(own.has(name) ? order.filter(x => own.has(x)).length - (own.size > order.length ? 0 : 1) : 0, 0, name); else order.push(name); } };
    from = Math.max(0, Math.min(from, total - 1)); count = Math.min(100, count);
    const site = p.sites.get(l.site);
    for (let k = from; k < Math.min(total, from + count); k++) {
      const values = {}, begin = l.rounds[k], end = k + 1 < total ? l.rounds[k + 1] : story.endOfLoop(l) + (l.ended ? 0 : 1);
      if (site.kind === 'while') for (const q of this.r.parts({ parts: [site.test], event: p.lastAt(l.site, k + 1 < total ? p.steps[l.rounds[k + 1]].event : p.n, l.call, [OP.t]), call: l.call })) if (/^\w+$/.test(q.text)) { values[q.text] = short(d.text(q.val, q.event, q.text, 40), 40); own.add(q.text); if (!order.includes(q.text)) order.unshift(q.text); }
      const things = new Map();
      for (let n = begin, seen = 0; n >= 0 && n < end && seen < 300; n = p.next[n], seen++) {
        const inner = story.loopsAt(n)[0], deep = inner && inner !== l && inner.rounds[0] > l.rounds[0];
        for (const w of story.writes(n)) { if (deep && w.site.each) continue; if (w.site.each && !deep) { own.add(w.name); if (!order.includes(w.name)) order.splice(order.filter(x => own.has(x)).length, 0, w.name); } values[w.name] = w.raw === 'u' ? 'gone' : short(w.now.text, 60); see(w.name); }
        for (const x of story.changes(n)) if (x.name && things.size < 8) things.set(x.name, x);
        if (deep) continue;
        const c = story.check(n);
        if (c && c.site.kind === 'if') { const name = short(c.text, 40) + ' ?'; values[name] = c.ok; see(name); }
        const out = story.printed(n).out;
        if (out) { values.prints = quote(short((values.prints ? values.prints.slice(1, -1) : '') + out.replace(/\n$/, ' ').trimEnd(), 40)); see('prints'); }
      }
      for (const [name, x] of things) { const e = k + 1 < total ? p.steps[l.rounds[k + 1]].event - 1 : p.endOf(story.endOfLoop(l)); values[name] = BOXED.has(x.object.kind) || x.object.kind === 'object' ? d.object(x.object, e, 50) : 'changed'; see(name); }
      rows.push({ k, step: begin, values });
    }
    return { id, late: l.late, line: l.line, file: this.short(l.file), total, from, columns: order.slice(0, 12), rows, ended: l.ended, last: l.last >= 0 ? l.last : l.rounds[total - 1] };
  }

  // ---------------------------------------------------------------- who set this value, and all its values

  who({ addr, n }) {
    n = this.step_(n);
    const { p, r } = this, e = p.endOf(n), way = r.who(Number(addr), e), stops = way.map(s => this.stop(s)).filter(Boolean), made = way.find(s => s.made && s.parts);
    const parts = made ? r.parts(made).map(q => { const w = r.ofSite(q.site, q.event + 1, q.call)[0]; return w && w.line ? this.stop({ ...w, kind: 'part', name: q.text, val: q.val }) : null; }).filter(Boolean) : [];
    return { step: way.length ? way[0].step : -1, stops, parts, lost: !way.length || !!way[way.length - 1].lost, never: false };
  }
  stop(s) { if (!s.file || !s.line) return null; return { file: this.short(s.file), line: s.line, text: (this.lines(s.file)[s.line - 1] || '').trim(), why: words.stop(s, s.val === undefined || s.val === null ? undefined : short(this.d.text(s.val, s.event, s.name, 50), 60)), made: !!s.made, step: s.step === undefined ? -1 : s.step }; }
  history({ addr, n }) {
    n = this.step_(n);
    const { p, d } = this, at = placeFrom(Number(addr)), x = 'object' in at ? p.objects.get(at.object) : p.calls[at.call], list = !x ? null : 'object' in at ? x.fields.get(at.word) : x.vars.get(p.tape.words[at.word]), out = [];
    if (!list) return { total: 0, first: 0, now: -1, list: [] };
    const name = 'object' in at ? '' : p.tape.words[at.word];
    for (let i = 0; i < list.length; i += 3) out.push({ step: p.stepOf[list[i]], text: list[i + 1] < 0 ? 'gone' : short(d.text(p.raw(list[i + 1]), list[i], name || p.tape.words[at.word], 60), 80), thread: undefined });
    const now = out.findLastIndex(q => q.step <= n), first = Math.max(0, Math.min(now - 40, out.length - 80));
    return { total: out.length, first, now: now - first, list: out.slice(first, first + 80) };
  }

  // ---------------------------------------------------------------- search

  find({ text }) {
    const { p, d } = this, t = p.tape, q = String(text).trim(), low = q.toLowerCase(), groups = [];
    if (!q) return groups;
    const names = new Map();
    for (const c of p.calls) if (!c.module && c.fn.toLowerCase().includes(low)) { const g = names.get(c.fn); if (g) g.count++; else names.set(c.fn, { count: 1, call: c }); }
    if (names.size) groups.push({ title: 'Functions', items: [...names].slice(0, 12).map(([fn, g]) => ({ step: Math.max(0, g.call.first >= 0 ? g.call.first : g.call.by), text: fn + '()', note: g.count === 1 ? 'called once' : `called ${g.count} times`, place: `${this.short(g.call.file)}:${g.call.line}` })) });
    const items = [], fits = new Map(), same = v => { if (!fits.has(v)) { const x = d.parse(p.raw(v)); fits.set(v, x.text === q || x.plain === q); } return fits.get(v); };
    for (let e = 0; e < p.n && items.length < 30; e++) if (t.op[e] === OP.w && t.val[e] >= 0 && same(t.val[e]) && p.stepOf[e] >= 0) { const s = p.steps[p.stepOf[e]], site = p.sites.get(t.a[e]); items.push({ step: p.stepOf[e], text: `${site.name} = ${d.text(p.raw(t.val[e]), e, site.name)}`, note: `step ${p.stepOf[e] + 1}`, place: `${this.short(s.file)}:${s.line}` }); }
    if (items.length) groups.push({ title: 'Became this value', items });
    const lines = [], first = new Map();
    p.steps.forEach((s, i) => { const k = s.file + ':' + s.line; if (!first.has(k)) first.set(k, i); });
    for (const [f, m] of this.counts) { const all = this.lines(f); for (const [l, times] of [...m].sort((a, b) => a[0] - b[0])) if (lines.length < 40 && (all[l - 1] || '').toLowerCase().includes(low)) lines.push({ step: first.get(f + ':' + l), text: all[l - 1].trim(), note: `ran ${times === 1 ? 'once' : times + ' times'}`, place: `${this.short(f)}:${l}` }); }
    if (lines.length) groups.push({ title: 'Lines that ran', items: lines });
    const prints = [];
    for (const e of p.prints) { if (prints.length >= 20) break; const x = JSON.parse(t.valueAt(e)); if (x.toLowerCase().includes(low)) { const s = p.steps[p.stepOf[e]]; prints.push({ step: p.stepOf[e], text: short(quote(x), 80), note: 'printed', place: s ? `${this.short(s.file)}:${s.line}` : '' }); } }
    if (prints.length) groups.push({ title: 'Printed', items: prints });
    return groups;
  }

  // ---------------------------------------------------------------- this is wrong. Why?

  /** Where does it begin? at, size: a wrong part of the output. text: the same, as text. step: a line. addr and n: a value on the screen. name and line: a line that did not run. Nothing: the end of the program, or the first wrong word.
   *  answers: what the person said until now, see why.js */
  why(q) {
    this.why_ = this.why_ || new Why(this);
    const from = this.whyFrom(q), { answers = [] } = q;
    return from.none ? { title: from.none, notes: from.notes || [], groups: [], way: [], place: null, done: true, lost: false, asked: 0 } : { ...talk(this.why_.ask({ ...from, answers: answers.map(String) })), from };
  }
  whyFrom({ end = false, at = -1, size = 1, step = -1, text = '', addr, n = -1, name = '', line = 0 }) {
    const { p, card, run } = this, number = (x, d) => (Number.isFinite(Number(x)) ? Math.floor(Number(x)) : d);
    if (name) { const f = p.sites.files.find(x => x && this.short(x.path) === name); if (!f) return { none: 'This file does not belong to the run' }; return { file: f.path, line: number(line, 0), n: n >= 0 ? this.step_(n) : -1 }; }
    if (addr !== undefined) return { addr: Number(addr), n: this.step_(n) };
    if (text) { const all = printed(this).text, k = number(at, -1) >= 0 && all.startsWith(String(text), number(at, -1)) ? number(at, -1) : all.lastIndexOf(String(text)); return k < 0 ? { none: 'The program did not print this text' } : { at: k, size: String(text).length }; }
    if (end) return { at: printed(this).text.length, size: 1 };
    if (number(at, -1) >= 0) return { at: number(at, -1), size: Math.max(1, number(size, 1)) };
    if (number(step, -1) >= 0) return { step: this.step_(step) };
    if (card.status === 'wrong_output') { const a = printed(this).text, b = String(run.card.expected || ''); let k = 0; while (k < a.length && a[k] === b[k]) k++; if (k < b.length || k < a.length) return { at: k, size: 1 }; }
    if (card.stopped && card.stopped.step >= 0) return { step: card.stopped.step };
    return { none: 'What is wrong?', notes: ['This program ended without an error. Mark the wrong part of the output, or a wrong value. Is something missing at the end of the output? Then ask about its end.'] };
  }

  // ---------------------------------------------------------------- the time line

  time({ width = 600 }) {
    const { p } = this, n = p.steps.length, w = Math.max(1, Math.min(2000, Math.floor(width), n)), depth = new Array(w).fill(0), fn = new Array(w).fill(-1), prints = [], names = [], number = new Map();
    for (let i = 0; i < n; i++) { const c = p.calls[p.steps[i].call], x = Math.floor(i * w / n); if (c.depth + 1 > depth[x]) { depth[x] = c.depth + 1; let k = number.get(c.fn); if (k === undefined) { number.set(c.fn, k = names.length); names.push(c.fn); } fn[x] = k; } }
    let last = -1;
    for (const e of p.prints) { const s = p.stepOf[e]; if (s < 0) continue; const x = Math.floor(s * w / n); if (x !== last) prints.push(last = x); }
    return { width: w, depth, fn, names: names.slice(0, 200), prints, max: Math.max(1, ...depth) };
  }
}
void fs; void LISTS;

module.exports = { TapeView };
