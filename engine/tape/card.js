'use strict';
// Makes the card: what happened, where, which value was bad, and the way of this value back to the line where it began.
// This file knows the diary, but no language. What an error message means is in python.js, javascript.js, java.js.
const { OP, STATEMENTS } = require('./read');
const { short, LISTS, quote } = require('./data');
const { PUTS } = require('./trail');
const words = require('./words');

const LEAVES = new Set(['const', 'function']);

class Maker {
  /** @param {import('./play').Play} play  @param {import('./data').Data} data  @param {import('./trail').Trail} trail
   *  @param {{stdout: string, stderr: string, code: number, signal: number, timedOut: boolean, waiting?: boolean, seconds?: number, expected?: string}} run */
  constructor(play, data, trail, run) {
    this.p = play; this.d = data; this.r = trail; this.t = play.tape; this.s = play.sites; this.lang = data.lang; this.run = run; this.stops = []; this.further = [];
    this.card = { version: 2, status: 'ok', stopped: null, bad: [], chain: [], born: null, trail: 'complete', expected: run.expected === undefined ? null : run.expected, printed: null, notes: [], more: [] };
  }

  make() {
    const { card, run, p } = this, good = run.expected === undefined || run.stdout.trim() === run.expected.trim(), x = p.uncaught || this.inThread();
    if (run.waiting) { card.status = 'waits_for_input'; card.why = 'the program waits for input'; card.stopped = this.spotOf(p.steps.length - 1); } else if (run.tooMuch) { card.status = 'too_much_memory'; card.why = `the program used more than ${run.tooMuch} MB of memory, so I stopped it`; card.stopped = this.spotOf(p.steps.length - 1); this.endless(true); } else if (run.timedOut) this.endless(); else if (x) this.thrown(x); else if (run.signal) { card.status = 'crash'; card.why = `the program was stopped by the system (signal ${run.signal})`; card.stopped = this.spotOf(p.steps.length - 1); } else if (!good) this.wrong(); else if (run.code) this.exit();
    return this.finish();
  }
  inThread() { for (const x of this.p.throws.values()) if (x.thread) return x; return null; }
  spotOf(n, line) { const s = this.p.steps[n]; return s ? this.spot(s.file, line || s.line, n) : null; }
  spot(file, line, step = -1) { const f = this.s.files.find(y => y && y.path === file); return { file, line, text: ((f && f.lines[line - 1]) || '').trim(), step }; }
  text(site) { return site ? this.s.text(this.s.get(site)) : ''; }

  // ---------------------------------------------------------------- an exception that nobody caught

  thrown(x) {
    const { card } = this, n = x.step;
    card.status = 'crash'; card.stopped = x.file ? this.spot(x.file, x.line, n) : this.spotOf(n);
    if (!card.stopped) return;
    const f = this.failing(x), at = f ? this.s.get(f) : null, now = { x, site: at, e: x.event, call: x.call, n };
    const raise = at && this.s.statement(at.id), own = raise && raise.kind === 'line' && raise.name === 'raise' && at.id === raise.id;
    card.exception = x.type;
    if (raise && raise.kind === 'line' && raise.name === 'assert' && this.lang.isCheck(x)) this.assertion(now, raise);
    else if (own) { card.status = 'stopped_itself'; card.why = `nobody caught the exception ${x.type}${x.text ? ': ' + short(x.text, 200) : ''}`; this.decided(raise.id, now); } else if (this.lang.exits(x)) { this.exit(x); return; } else this.lang.failure(this, now);
    if (!card.why) card.why = `${x.type}${x.text ? ': ' + short(x.text, 200) : ''}`;
  }
  /** Which part of the line could not be calculated? We know the last part that was: it is the next one. */
  failing(x) {
    const { p, t } = this, step = p.steps[x.step];
    if (!step) return 0;
    for (let e = x.event - 1; e >= step.event; e--) {
      if (p.stepOf[e] !== x.step) continue;
      const k = t.a[e];
      switch (t.op[e]) {
        case OP.s: { const s = this.s.get(k); return s.kids ? this.into(this.kids(s)[0]) : k; }
        case OP.v: case OP.a: { const s = this.s.get(k); if (s.kind === 'function') return 0; return this.after(k); }
        case OP.c: { const s = this.s.get(k), a = s.args.map(q => q[1]).filter(Boolean)[0]; return a ? this.into(a) : k; }
        case OP.t: { const s = this.s.get(k); if (STATEMENTS.has(s.kind)) return s.id; const up = this.s.get(s.up); return up.kind === 'choice' ? this.into(up.parts[t.valueAt(e) === '1' ? 0 : 1]) : up.id; }
        case OP.w: case OP.W: return this.after(k);
        case OP.f: return k;
        default:
      }
    }
    return step.site;
  }
  kids(s) { return (s.kids || []).filter(k => !STATEMENTS.has(this.s.get(k).kind) || this.s.get(k).kind === 'function'); }
  into(k) {                                                    // the first part of this expression that is calculated
    if (!k) return 0;
    const s = this.s.get(k);
    if (LEAVES.has(s.kind)) return this.after(k);
    if (s.kind === 'name') return s.set ? this.after(k) : k;
    const kids = this.kids(s);
    return kids.length ? this.into(kids[0]) : k;
  }
  after(k) {
    const s = this.s.get(k), up = this.s.get(s.up);
    if (!up || STATEMENTS.has(s.kind) && s.kind !== 'function') return k;
    if (up.kind === 'call' && k === up.of) return up.id;       // the function itself is not there
    if (up.kind === 'choice' && up.parts.includes(k)) return up.id;
    const kids = this.kids(up), next = kids[kids.indexOf(k) + 1];
    return next ? this.into(next) : up.id;
  }

  assertion(now, line) {
    const { card } = this;
    card.status = 'stopped_itself'; card.why = `the check ${short(this.text(line.test), 80)} was not true${now.x.text ? ': ' + short(now.x.text, 120) : ''}`;
    this.useParts(line.test, now, true);
  }
  // The values in a check: they are shown, and we follow the first one that was not written in the check itself
  useParts(site, now, show) {
    const parts = this.r.parts({ parts: [site], event: now.e, call: now.call }), ways = parts.map(q => this.r.ofSite(q.site, q.event + 1, q.call));
    if (show) this.card.bad = parts.slice(0, 3).map(q => ({ name: q.text, value: this.d.text(q.val, q.event, q.text) }));
    const best = ways.findIndex(w => w.length && !w[w.length - 1].lost && w[w.length - 1].kind !== 'new' && w[w.length - 1].kind !== 'counts');
    if (best >= 0) this.stops.push(...ways[best]);
    ways.forEach((w, i) => { if (i !== best) this.further.push(...w); });
  }
  /** The loop around the line that failed. on: names whose value the check of the loop should have stopped */
  loopCheck(now, on, why) {
    const names = new Set(on.flatMap(k => this.r.parts({ parts: [k], event: now.e, call: now.call }).map(q => q.text)));
    for (let s = now.site; s && s.kind !== 'function' && s.kind !== 'module'; s = this.s.get(s.up)) {
      if (s.kind !== 'while') continue;
      const e = this.p.lastAt(s.id, now.e, now.call, [OP.t]), used = this.r.parts({ parts: [s.test], event: now.e, call: now.call }).some(q => [...names].some(n => q.text === n || (q.text.startsWith(n) && /^[.[]/.test(q.text.slice(n.length)))));
      if (e < 0) return false;
      if (used) for (const q of this.stops) q.made = false;
      const stop = { kind: 'setting', why: used ? why : 'this check let the loop go on', made: used, step: this.p.stepOf[e], file: this.s.pathOf(s), line: s.line };
      if (used) this.stops.unshift(stop); else this.stops.push(stop);
      return used;
    }
    return false;
  }
  /** Which checks decided that this line runs? The nearest "if" and its values. */
  decided(site, now) {
    const { p } = this;
    for (let s = this.s.get(site), k = 0; s && k < 30; s = this.s.get(s.up), k++) {
      if (s.kind === 'function' || s.kind === 'module') break;
      const up = this.s.get(s.up);
      if (s.kind !== 'branch' || !up || !up.test) { if (s.kind === 'except') { const x = p.throws.get(p.steps[this.lastStepOf(s.id, now)]?.caught); if (x && x.step >= 0) this.stops.push({ kind: 'setting', why: `the exception ${x.type} came from here`, step: x.step, file: x.file || p.steps[x.step].file, line: x.line || p.steps[x.step].line, made: true }); return; } continue; }
      const e = p.lastAt(up.id, now.e, now.call, [OP.t]);
      if (e < 0) continue;
      this.stops.push({ kind: 'decided', event: e, site: up.id, call: now.call, step: p.stepOf[e], file: this.s.pathOf(up), line: up.line });
      this.useParts(up.test, { ...now, e }, true);
      return;
    }
    // no check in this function: then the way was decided where it was called
    const c = p.calls[now.call];
    if (c && c.by >= 0 && c.via >= 0) this.stops.push({ kind: 'setting', why: `${c.fn}() is called here`, step: c.by, file: p.steps[c.by].file, line: this.s.get(this.t.a[c.via]).line, made: true });
  }
  lastStepOf(site, now) { for (let i = now.n; i >= 0; i--) if (this.p.steps[i].site === site && this.p.steps[i].call === now.call) return i; return -1; }

  exit(x) {
    const { card, run, p } = this, n = x ? x.step : p.steps.length - 1;
    card.status = 'stopped_itself'; card.stopped = x && x.file ? this.spot(x.file, x.line, n) : this.spotOf(n);
    const said = (x && x.text && !/^-?\d+$/.test(x.text) ? x.text : run.stderr.trim().split('\n').pop() || '').trim();
    card.why = `the program ended itself with the number ${run.code}${said ? ' and said: ' + short(said, 160) : ''}`;
    if (card.stopped && n >= 0) this.decided(p.steps[n].site, { x, e: p.endOf(n), call: p.steps[n].call, n });
  }

  // ---------------------------------------------------------------- small helpers for the words of a language

  raw(site, now) { return this.r.valueOf(site, now.e, now.call); }
  show(site, now, note) { const raw = this.raw(site, now), name = this.text(site); if (raw !== null && name && this.s.get(site).kind !== 'const') this.card.bad.push({ name: short(name, 60), value: this.d.text(raw, now.e, name, 80), ...(note ? { note } : {}) }); return raw; }
  follow(site, now) { const s = this.s.get(site); if (!s || s.kind === 'const') return false; const way = this.r.ofSite(site, now.e, now.call); this.stops.push(...way); this.empties(); return way.length > 0; }
  here(why) { const { stopped } = this.card; if (stopped) this.stops.push({ kind: 'setting', why, made: true, step: stopped.step, file: stopped.file, line: stopped.line }); }
  sizeOf(raw) { const x = this.d.objectOf(raw || 'u'), v = !x && raw && this.d.parse(raw); return x ? this.d.size(x, this.p.n) : v && v.plain !== undefined ? v.length || v.plain.length : 0; }

  // The value came from len(x). Then the question is: why has x this size?
  empties() {
    const last = this.stops[this.stops.length - 1];
    if (!last || last.kind !== 'library_gave' || !/^(len|size|length)$/.test(last.lib || '')) return;
    const s = this.s.get(last.site), of = s.kind === 'call' ? (s.args[0] ? s.args[0][1] : s.of) : 0, inner = this.callIn(s, /^(len|size)$/), arg = inner || of, raw = arg && this.r.valueOf(arg, last.event + 1, last.call), x = raw && this.d.objectOf(raw);
    if (!x) return;
    last.made = false;
    if (!this.d.size(x, last.event)) { this.whyEmpty(x, last.event, this.text(arg), last.call); return; }
    const z = this.p.sizeAt(x, last.event);
    if (z.cause >= 0 && z.cause !== x.born) this.stops.push({ kind: 'setting', name: this.text(arg), why: `${this.text(arg)} has ${z.val} ${z.val === 1 ? 'thing' : 'things'} since here`, made: true, step: this.p.stepOf[z.event], file: this.s.pathOf(this.s.get(this.t.a[z.cause])), line: this.s.get(this.t.a[z.cause]).line });
    else this.stops.push(...this.r.ofSite(arg, last.event + 1, last.call));
    this.shared(x);
  }
  /** A list that is a default value (def add(x, basket=[])) is made once, and all calls share it. */
  shared(x) {
    if (!x) return false;
    const b = this.r.bornIn(x), f = b.site && this.s.list.find(q => q && q.kind === 'function' && (q.defaults || []).includes(b.site.id)), used = f ? this.p.calls.filter(c => c.site === f.id).length : 0;
    if (!f || used < 2) return false;
    for (const s of this.stops) s.made = false;
    this.stops.push({ kind: 'setting', made: true, why: `this ${this.lang.boxName(x.kind)} is made only once, so all ${used} calls of ${f.name}() use the same one`, step: this.p.stepOf[b.event], file: this.s.pathOf(b.site), line: b.site.line });
    return true;
  }
  callIn(s, name) { return s.kind === 'call' && name.test(s.name) && s.args[0] ? s.args[0][1] : 0; }

  /** Why is this list empty? Somebody took everything out, or nothing was ever put in. */
  whyEmpty(x, e, name, call) {
    const { p, t } = this, sizes = [];
    for (let i = 0; i < x.sizes.length && x.sizes[i] <= e; i += 3) sizes.push(x.sizes.slice(i, i + 3));
    const last = sizes[sizes.length - 1], put = (o) => this.stops.push({ made: true, kind: 'setting', name, ...o, file: o.file || p.steps[o.step].file, line: o.line || p.steps[o.step].line });
    if (sizes.length > 1 && last && last[2] !== x.born) {
      const s = last[2] >= 0 ? this.s.get(t.a[last[2]]) : null;
      put({ why: s && s.kind === 'call' ? `${s.name}() takes the last thing out of ${name || 'it'} here` : `${name || 'it'} is empty since here`, step: p.stepOf[last[0]], line: s ? s.line : undefined });
      return;
    }
    const b = this.r.bornIn(x), s = b.site;
    if (!s) {
      if (b.put && b.put.rest) { put({ why: `nothing is left for ${name || 'it'} here`, step: p.stepOf[b.event], file: this.s.pathOf(b.put), line: b.put.line, made: true }); this.moreParts([b.put.rest], b); }
      return;
    }
    const at = { step: p.stepOf[b.event], file: this.s.pathOf(s), line: s.line };
    if (s.kind === 'comp') {
      const from = s.lists[0] && this.r.valueOf(s.lists[0][0], b.event, b.call), o = from && this.d.objectOf(from), checks = s.lists.flatMap(l => l[2] || []);
      if (o && LISTS.has(o.kind) && !this.d.size(o, b.event)) { put({ ...at, why: `${name || 'it'} is empty, because ${short(this.text(s.lists[0][0]), 30)} is empty`, made: false }); this.whyEmpty(o, b.event, this.text(s.lists[0][0]), b.call); return; }
      if (checks.length) { put({ ...at, why: `nothing passed the check ${short(this.text(checks[0]), 60)}`, made: true }); this.moreParts(checks, b); return; }
      put({ ...at, why: `${name || 'it'} was made empty here` });
      return;
    }
    if (s.kind === 'build') {
      const place = this.neverPut(x, name, b);
      put({ ...at, why: `${name || 'it'} is made empty here, and nothing is ever put in`, made: !place });
      if (place) this.neverRan(place, e, name);
      return;
    }
    put({ ...at, why: s.kind === 'call' ? `${s.name}() gave back something empty here` : `${name || 'it'} was made empty here` });
    if (s.kind === 'call') this.moreParts([...(s.method ? [s.of] : []), ...s.args.map(a => a[1])], b);
  }
  // The values in a check that nothing passed: they belong to the way
  moreParts(sites, b) {
    const parts = this.r.parts({ parts: sites, event: b.event, call: b.call }), ways = parts.map(q => this.r.ofSite(q.site, q.event + 1, q.call)).filter(w => w.length && w[w.length - 1].made);
    const way = ways.find(w => !w.some(s => s.kind === 'taken' || s.kind === 'counts')) || ways[0];         // a value that is the same in every round explains more than the thing of this round
    if (!way) return;
    for (const s of this.stops) s.made = false;
    this.stops.push(...way);
    for (const w of ways) if (w !== way) this.further.push(...w);
  }
  // A line that puts things into this list, but that never ran: out.append(x) inside an "if"
  neverPut(x, name, b) {
    const home = this.s.functionOf(b.site.id);
    // the name that the list got where it was made
    let up = this.s.get(b.site.up), own = '';
    if (up && up.kind === 'line' && up.name === 'assign') { const set = (up.kids || []).map(k => this.s.get(k)).find(k => k.set); if (set) own = this.s.text(set); }
    return this.s.list.find(s => s && s.kind === 'call' && s.method && PUTS.has(s.name) && s.of && [own, name].includes(this.s.text(this.s.get(s.of))) && (this.s.functionOf(s.id) === home || own.includes('.')) && this.p.lastAt(s.id, 1e15, -1, [OP.c]) < 0) || null;
  }
  // Why did this line never run? The check around it said no, or the loop had nothing to do.
  neverRan(site, e, name) {
    const { p } = this;
    for (let s = this.s.get(site.id); s && s.kind !== 'function' && s.kind !== 'module'; s = this.s.get(s.up)) {
      const up = this.s.get(s.up);
      if (s.kind !== 'branch' || !up) continue;
      if (up.kind === 'for') { const at = p.lastAt(up.value, e, -1, [OP.v, OP.a]), o = at >= 0 && this.d.objectOf(p.raw(this.t.val[at])); if (o && !this.d.size(o, e)) { this.stops.push({ kind: 'setting', made: false, why: `this loop had nothing to do, ${short(this.text(up.value), 30)} is empty`, step: p.stepOf[at], file: this.s.pathOf(up), line: up.line }); this.whyEmpty(o, e, this.text(up.value), p.callAt(at)); return; } continue; }
      const at = p.lastAt(up.id, e, -1, [OP.t]);
      if (at < 0) continue;
      this.stops.push({ kind: 'setting', made: true, why: `this check never let anything into ${name || 'it'}`, step: p.stepOf[at], file: this.s.pathOf(up), line: up.line });
      this.moreParts([up.test], { event: at, call: p.callAt(at) });
      return;
    }
  }

  // ---------------------------------------------------------------- the output is wrong

  wrong() {
    const { card, run, p, t } = this, got = run.stdout.replace(/\r/g, ''), want = run.expected.replace(/\r/g, ''), a = got.split(/(\s+)/), b = want.split(/\s+/).filter(Boolean);
    let k = 0, at = 0, word = '';
    for (const w of a) { if (w && !/^\s+$/.test(w)) { if (w !== b[k]) { word = w; break; } k++; } at += w.length; }
    card.status = 'wrong_output'; card.printed = word; card.why = word ? `printed "${short(word, 60)}", expected "${short(b[k] || '', 60)}"` : `printed nothing more, expected "${short(b[k] || '', 60)}"`;
    if (word && b[k]) { let i = 0; while (i < word.length && word[i] === b[k][i]) i++; const digits = /[\d.]+$/.exec(word.slice(0, i)), more = /^[\d.]/.test(word.slice(i)) || /^[\d.]/.test(b[k].slice(i)); at += Math.min(digits && more ? i - digits[0].length : i, word.length - 1); }      // 58.32 and 58.4: the whole number is wrong, not only one digit
    let sum = 0, e = -1, off = 0;
    for (const q of p.prints) { if (t.op[q] !== OP.P) continue; const n = JSON.parse(t.valueAt(q)).length; if (sum + n > at) { e = q; off = at - sum; break; } sum += n; }
    if (!word || e < 0) {                                      // something is missing at the end
      const last = [...p.prints].reverse().find(q => t.op[q] === OP.P), n = last === undefined ? p.steps.length - 1 : p.stepOf[last];
      card.stopped = this.spotOf(n);
      if (last !== undefined) this.decided(p.steps[n].site, { e: last, call: p.callAt(last), n });
      return;
    }
    const n = p.stepOf[e], call = p.callAt(e);
    card.stopped = this.spotOf(n);
    const c = this.printing(e, call);
    if (!c) return;
    card.stopped = this.spot(card.stopped.file, c.site.line, n);
    const now = { e: c.event + 1, call, n };
    for (let q = c.event; q < e; q++) if (p.stepOf[q] === n || p.callAt(q) === call) now.e = q + 1;
    const found = this.piece(c, e, off, now), site = found && found.site;
    if (!site) return;
    const s = this.s.get(site), x = this.d.objectOf(this.raw(site, now) || 'u');
    if (found.place !== undefined) { const f = x && this.d.field(x, String(found.place), now.e); if (f) this.stops.push(...this.r.follow({ object: x.id, key: f.key, e: now.e })); return; }
    this.show(site, now);
    if (x && this.inList(x, site, found.text, found.off, now)) { this.letIn(); return; }
    if (s.kind === 'const') { this.decided(p.steps[n].site, now); return; }
    this.follow(site, now);
    if (!this.stops.length) this.useParts(site, now, false);
    this.letIn();
  }
  printing(e, call) {                                          // the call of print() that this text comes from
    const { p, t } = this;
    for (let q = e; q >= 0 && q > e - 200000; q--) if (t.op[q] === OP.c && t.keyAt(q) !== '1' && p.callAt(q) === call) { const s = this.s.get(t.a[q]); if (this.lang.prints.test(s.name)) return { event: q, site: s }; } else if (t.op[q] === OP.s && p.callAt(q) === call) return null;
    return null;
  }
  // print("a", b, f"{c} d"): in which part is the wrong letter?
  piece(c, e, off, now) {
    const { p, t } = this, args = c.site.args.filter(a => a[0] === '' || a[0] === '*'), order = p.prints.filter(q => q > c.event && q <= e);
    let k = this.lang.pieceOf ? this.lang.pieceOf(order.length - 1, args.length) : 0, text = JSON.parse(t.valueAt(e));
    const star = args.findIndex(a => a[0] === '*');
    if (star >= 0 && k >= star) { const o = this.d.objectOf(this.raw(args[star][1], now) || 'u'); return o ? { site: args[star][1], text: '', off: 0, place: k - star } : null; }
    if (k >= args.length) k = args.length - 1;
    let site = args[k] && args[k][1];
    for (let deep = 0; site && deep < 6; deep++) {
      const s = this.s.get(site);
      if (s.kind !== 'text' && !(s.kind === 'math' && s.name === '+' && (this.raw(site, now) || '')[0] === 's') && !(s.kind === 'call' && /^(str|format|join|String|toString|valueOf|fixed|toFixed)$/.test(s.name)) && !(s.kind === 'math' && s.name === '%' && (this.raw(site, now) || '')[0] === 's')) break;
      const parts = s.kind === 'call' ? [...(s.name === 'format' || s.name === 'str' || s.name === 'String' || s.name === 'valueOf' ? [] : [s.of]), ...s.args.map(a => a[1])] : s.name === '%' ? this.r.parts({ parts: [s.parts[1]], event: now.e, call: now.call }).map(q => q.site) : s.parts;
      let from = 0, best = 0;                                  // the parts stand one after the other in the text
      for (const q of parts || []) { const v = this.shown(q, now); if (v === null || v === '') continue; const i = text.indexOf(v, from); if (i < 0) { if (!best && this.s.get(q).kind !== 'const') best = q; continue; } if (i > off && best) break; best = q; if (i + v.length > off) { off = Math.max(0, off - i); text = v; break; } from = i + v.length; }
      if (!best) break;
      site = best;
    }
    return site ? { site, text, off } : null;
  }
  /** print(numbers): which thing in the list is the wrong one? */
  inList(x, site, text, off, now) {
    const { d, r } = this, all = this.lang.written ? this.lang.written(d, 'o' + x.id, now.e) : null, found = all && text ? all.leaves.find(q => q.to > off) || all.leaves[all.leaves.length - 1] : null, name = this.text(site);
    if (this.changedInLoop(x, now)) return true;
    if (!found || (all.text !== text.trim() && !text.includes(all.text))) return false;
    // the same list stands at two places: [[0] * 3] * 3
    for (let i = 0; i + 1 < found.path.length; i++) {
      const { object: o, key } = found.path[i], inner = d.objectOf(this.p.raw(this.p.fieldAt(o, key, now.e).val)), twin = d.fields(o, now.e, 200).find(f => f.key !== key && this.p.raw(f.val) === 'o' + inner.id);
      if (twin) { const way = r.follow({ object: inner.id, key: found.path[i + 1].key, e: now.e }), b = r.bornIn(o); if (way.length > 0 && b.site) { this.stops.push({ kind: 'setting', made: true, why: `${r.nameOf(o, key)} and ${r.nameOf(o, twin.key)} are the same ${this.lang.boxName(inner.kind)} since here`, step: this.p.stepOf[b.event], file: this.s.pathOf(b.site), line: b.site.line }, ...way.map(s => ({ ...s, made: false }))); return true; } }
    }
    const last = found.path[found.path.length - 1];
    this.card.bad.unshift({ name: short(name + found.path.map(q => r.nameOf(q.object, q.key)).join(''), 50), value: found.text });
    const way = r.follow({ object: last.object.id, key: last.key, e: now.e });
    if (!this.twoNames(x, name, way, now)) this.stops.push(...way);
    return this.stops.length > 0;
  }
  // ordered = numbers; ordered.sort(): both names belong to the same list
  twoNames(x, name, way, now) {
    const by = way.find(s => s.site && ['inside', 'moved', 'put'].includes(s.kind) || (s.site && this.s.get(s.site).kind === 'item')), of = by && this.s.get(by.site).of, other = of ? this.text(of) : '', c = this.p.calls[now.call];
    if (!by || !other || other === name || by.call !== now.call) return false;
    if (!/^\w+$/.test(other)) return this.twoOwners(x, name, other, of, by, way);
    const w = this.p.varAt(c, other, by.event), s = w && w.site > 0 ? this.s.get(w.site) : null, from = s && s.from ? this.s.get(s.from) : null;
    if (!from || this.p.raw(w.val) !== 'o' + x.id || !['name', 'attr', 'item'].includes(from.kind)) return false;
    this.stops.push({ kind: 'setting', made: true, why: `${other} and ${this.s.text(from)} are two names for the same ${this.lang.boxName(x.kind)} since here`, step: this.p.stepOf[w.event], file: this.s.pathOf(s), line: s.line }, ...way.map(q => ({ ...q, made: false })));
    return true;
  }
  // work = copy.copy(start); work["numbers"].append(3): the list inside belongs to both
  twoOwners(x, name, other, of, by, way) {
    const { p, r, d } = this, s = this.s.get(of), e = p.lastAt(of, by.event + 1, by.call, [OP.a]);
    if (e < 0 || (s.kind !== 'item' && s.kind !== 'attr')) return false;
    const box = p.objects.get(this.t.on[e]), f = box && p.fieldAt(box, this.t.key[e], e);
    if (!f || p.raw(f.val) !== 'o' + x.id || f.cause !== box.born) return false;
    const b = r.bornIn(box);
    if (!b.site || b.site.kind !== 'call' || ![...p.objects.values()].some(q => q !== box && d.fields(q, b.event, 200).some(g => p.raw(g.val) === 'o' + x.id && g.event < box.born))) return false;
    this.stops.push({ kind: 'setting', made: true, why: `${b.site.name}() made a new ${this.lang.boxName(box.kind)}, but what is inside was not copied: ${other} and ${name} are the same ${this.lang.boxName(x.kind)} since here`, step: p.stepOf[b.event], file: this.s.pathOf(b.site), line: b.site.line }, ...way.map(q => ({ ...q, made: false })));
    return true;
  }
  /** The wrong value only counts or was taken from a list, and then a check let it in: then the check is the interesting line */
  letIn() {
    const { p } = this, end = this.stops[this.stops.length - 1], put = this.stops.find(s => s.kind === 'put' && s.site);
    if (!put || !end || !['counts', 'taken'].includes(end.kind)) return;
    for (let s = this.s.get(put.site); s && s.kind !== 'function' && s.kind !== 'module'; s = this.s.get(s.up)) {
      const up = this.s.get(s.up);
      if (s.kind !== 'branch' || !up || up.kind !== 'if') continue;
      const e = p.lastAt(up.id, put.event, put.call, [OP.t]);
      if (e < 0) return;
      for (const q of this.stops) q.made = false;
      this.stops.splice(this.stops.indexOf(put) + 1, 0, { kind: 'setting', made: true, why: `this check let ${this.d.text(put.val, put.event)} in`, step: p.stepOf[e], file: this.s.pathOf(up), line: up.line });
      return;
    }
  }
  /** The checks and the loops around the lines of the way: they decided that these lines ran, and how often */
  around() {
    const { p } = this, out = [], seen = new Set();
    for (const stop of this.stops) {
      if (!(stop.step >= 0) || !p.steps[stop.step]) continue;
      const call = p.steps[stop.step].call, e = p.endOf(stop.step);
      for (let s = this.s.get(stop.site || p.steps[stop.step].site); s && s.kind !== 'function' && s.kind !== 'module'; s = this.s.get(s.up)) {
        const up = this.s.get(s.up);
        if (s.kind !== 'branch' || !up || seen.has(up.id + ':' + call)) continue;
        seen.add(up.id + ':' + call);
        const at = { file: this.s.pathOf(up), line: up.line }, loop = up.kind === 'if' ? null : p.loops.findLast(l => l.site === up.id && l.call === call && l.rounds[0] <= stop.step);
        if (up.kind === 'if') { const t = p.lastAt(up.id, e, call, [OP.t]); if (t >= 0) out.push({ kind: 'decided', ...at, step: p.stepOf[t] }); } else if (loop) out.push({ kind: 'setting', why: `this loop ran ${loop.rounds.length} ${loop.rounds.length === 1 ? 'time' : 'times'}`, ...at, step: loop.rounds[0] });
      }
    }
    return out;
  }
  /** for n in numbers: numbers.remove(n)   The loop then jumps over things */
  changedInLoop(x, now) {
    const { p, t } = this;
    for (const l of p.loops) {
      const s = this.s.get(l.site);
      if (s.kind !== 'for' || l.rounds.length < 1) continue;
      const at = p.lastAt(s.value, p.steps[l.rounds[0]].event + 200, l.call, [OP.v, OP.a]), from = p.steps[l.rounds[0]].event, to = l.last >= 0 ? p.steps[l.last].event : now.e;
      if (at < 0 || p.raw(t.val[at]) !== 'o' + x.id) continue;
      for (let i = 0; i < x.sizes.length; i += 3) {
        const e = x.sizes[i], why = x.sizes[i + 2];
        if (e <= from || e >= to || why < 0 || why === x.born) continue;
        const q = this.s.get(t.a[why]);
        this.stops.push({ kind: 'setting', made: true, why: `${this.text(s.value)} changes here, while the loop still goes through it`, step: p.stepOf[e], file: this.s.pathOf(q), line: q.line }, { kind: 'setting', why: 'this loop goes through the same list', made: false, step: l.rounds[0], file: l.file, line: l.line });
        return true;
      }
    }
    return false;
  }
  shown(site, now) { const raw = this.raw(site, now); if (raw === null) return null; const v = this.d.parse(raw); return v.plain !== undefined ? v.plain : v.kind === 'object' ? this.d.text(raw, now.e, '', 200) : v.text; }

  // ---------------------------------------------------------------- the program did not end

  endless(quiet) {
    const { card, p, t } = this, last = p.steps.length - 1;
    if (!quiet) { card.status = 'never_ends'; card.why = 'the program did not end'; }
    if (last < 0) return;
    card.stopped = this.spotOf(last);
    const open = [];
    for (let c = p.steps[last].call; c >= 0; c = p.calls[c].parent) open.push(c);
    let best = null;
    for (const l of p.loops) if (l.last < 0 && open.includes(l.call) && l.rounds.length > 3 && this.holds(l, last) && (!best || l.rounds.length > best.rounds.length)) best = l;
    const pending = p.calls[p.steps[last].call].pending, wait = pending[pending.length - 1];
    if (!quiet && wait && !wait.own && /^(sleep|join|accept|recv|get|wait|acquire|select|connect|run|result|input|readline)$/.test(this.s.get(wait.site).name) && !(best && best.rounds.length > 50)) {
      const s = this.s.get(wait.site);
      card.status = 'still_waits'; card.why = `the program was still waiting in ${s.name}() after ${Math.round(this.run.seconds || 10)} seconds`; card.stopped = this.spot(this.s.pathOf(s), s.line, last);
      this.stops.push({ kind: 'setting', why: 'the program waits here', step: last, file: card.stopped.file, line: s.line });
      return;
    }
    if (!best) {
      const deep = this.selfCalls(last);
      if (deep) { this.stops.push(...deep); if (!quiet) card.why = 'the program did not end: a function calls itself again and again'; }
      return;
    }
    const l = best, s = this.s.get(l.site), rounds = l.rounds, from = rounds[Math.max(0, rounds.length - 3)], lines = new Map();
    card.stopped = this.spot(l.file, l.line, rounds[rounds.length - 1]);
    for (let n = from; n >= 0 && n <= last && lines.size < 12; n = p.next[n]) { const q = p.steps[n]; if (!lines.has(q.line)) lines.set(q.line, n); }
    if (quiet) return;
    for (const [line, n] of [...lines].sort((a, b) => a[0] - b[0])) this.stops.push({ kind: 'repeats', step: n, file: l.file, line, made: false });
    card.born = { file: l.file, line: l.line, text: card.stopped.text };
    // the values of the check: do they change?
    if (s.kind === 'while') {
      const e = p.lastAt(s.id, t.n, l.call, [OP.t]), old = p.endOf(rounds[Math.max(0, rounds.length - 40)]);
      for (const q of this.r.parts({ parts: [s.test], event: e, call: l.call }).slice(0, 3)) {
        const before = p.lastAt(q.site, old, l.call, [OP.v, OP.a]), same = before >= 0 && this.d.text(p.raw(t.val[before]), before) === this.d.text(q.val, q.event);
        card.bad.push({ name: q.text, value: this.d.text(q.val, q.event, q.text), note: same ? `the same in the last ${Math.min(40, rounds.length)} rounds` : '' });
      }
    }
  }
  holds(l, last) { let c = this.p.steps[last].call, n = last; while (c !== l.call && c >= 0) { n = this.p.calls[c].by; c = this.p.calls[c].parent; } return n >= l.rounds[0]; }
  /** fact(n - 1) without an end: the line that calls, and how the arguments go on */
  selfCalls(n) {
    const { p } = this, c = p.calls[p.steps[n].call], same = [];
    for (let x = c; x; x = p.calls[x.parent]) { if (!same.length || p.calls[same[0]].fn === x.fn) same.push(x.id); if (same.length > 40) break; }
    const seen = [];
    for (let x = c, k = 0; x && k < 40; x = p.calls[x.parent], k++) seen.push(x.site);
    if (seen.length < 20 || new Set(seen).size > 6) return null;
    const x = p.calls[same[0]], from = p.calls[same.find(id => p.calls[id].parent >= 0)];
    for (const a of x.args.filter(q => q.name !== this.lang.self).slice(0, 2)) { const list = same.slice(0, 4).map(id => p.calls[id].args.find(q => q.name === a.name)).filter(Boolean).map(q => this.d.text(p.raw(q.val), q.event, a.name, 24)); this.card.bad.push({ name: a.name, value: list[0], note: list.length > 2 ? `before: ${list.slice(1).join(', ')}` : '' }); }
    return from.by >= 0 ? [{ kind: 'setting', why: `${x.fn}() calls itself here`, step: from.by, file: p.steps[from.by].file, line: from.via >= 0 ? this.s.get(this.t.a[from.via]).line : p.steps[from.by].line, made: true }] : null;
  }

  // ---------------------------------------------------------------- the end: stops become lines of the card

  finish() {
    const { card, p } = this, key = x => x.file + ':' + x.line, seen = new Map(), line = s => { const o = this.spot(s.file, s.line, s.step), v = s.val === undefined || s.val === null ? undefined : short(this.d.text(s.val, s.event, s.name, 50), 60); return { ...o, kind: s.kind === 'setting' ? 'set' : s.kind, why: words.stop(s, v), made: !!s.made }; };
    let born = null;
    for (const s of this.stops) {
      if (!s.line || !s.file) continue;
      const o = line(s), old = seen.get(key(o));
      if (o.made && !s.lost && !born) born = o;
      if (old) { if (o.made && !old.made) { old.made = true; old.why = o.why; old.kind = o.kind; } continue; }
      seen.set(key(o), o); card.chain.push(o);
      if (card.chain.length > 14) break;
    }
    if (card.status === 'ok') return card;
    card.born = born ? { file: born.file, line: born.line, text: born.text } : card.born;
    const end = this.stops[this.stops.length - 1];
    if (!born && !/^(never_ends|still_waits|waits_for_input|too_much_memory)$/.test(card.status)) card.trail = 'lost';
    if (end && end.lost) card.trail = 'lost';
    // What went into the made value, some lines further back
    const made = this.stops.filter(s => s.made && s.parts), todo = [...made.flatMap(s => this.r.parts(s))], more = [...this.further];
    const done = new Set();
    for (let i = 0; todo.length && i < 120; i++) {             // the newest first: so we come far back quickly
      const q = i < 6 ? todo.shift() : todo.pop(), id = q.site + ':' + q.event;
      if (done.has(id)) continue;
      done.add(id);
      const way = this.r.ofSite(q.site, q.event + 1, q.call);
      more.push(...way);
      for (const s of way.filter(x => x.made && x.parts)) todo.push(...this.r.parts(s));
    }
    more.splice(12, 0, ...this.around().slice(0, 6));
    for (const s of more) { if (!s.line || !s.file) continue; const o = line(s); if (seen.has(key(o)) || (card.stopped && key(card.stopped) === key(o))) continue; seen.set(key(o), o); card.more.push(o); if (card.more.length >= 16) break; }
    if (card.status === 'never_ends' || card.status === 'still_waits') card.more = [];
    void p; void quote;
    return card;
  }
}

/** The card of a program that could not start: a mistake in the way it is written */
function syntaxCard(file, line, why, text) {
  return { version: 2, status: 'build_failed', why, stopped: { file, line, text: (text || '').trim(), step: -1 }, bad: [], chain: [], more: [], born: null, trail: 'complete', expected: null, printed: null, notes: [] };
}

module.exports = { Maker, syntaxCard };
