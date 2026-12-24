'use strict';
// Makes the card: what happened, where, which value was bad, and the way of this value back to the line where it began.
// This file knows the diary, but no language. What an error message means is in python.js, javascript.js, java.js.
const { often, swallowed } = require('./often');
const { OP, STATEMENTS } = require('./read');
const { short, LISTS, quote } = require('./data');
const { PUTS } = require('./trail');
const words = require('./words');

const LEAVES = new Set(['const', 'function']);
const SKIPS = /^(Skipped|SkipTest|_ShouldStop|_UnexpectedSuccess|TestAbortedException|AssumptionViolatedException|TestSkippedError)$/;      // this test did not fail: it did not want to run

class Maker {
  get OP() { return OP; }
  /** @param {import('./play').Play} play  @param {import('./data').Data} data  @param {import('./trail').Trail} trail
   *  @param {{stdout: string, stderr: string, code: number, signal: number, timedOut: boolean, waiting?: boolean, seconds?: number, expected?: string}} run */
  constructor(play, data, trail, run) {
    this.p = play; this.d = data; this.r = trail; this.t = play.tape; this.s = play.sites; this.lang = data.lang; this.run = run; this.stops = []; this.further = [];
    this.card = { version: 2, status: 'ok', stopped: null, bad: [], chain: [], born: null, trail: 'complete', expected: run.expected === undefined ? null : run.expected, printed: null, notes: [], more: [] };
  }

  make() {
    const { card, run, p } = this, good = run.expected === undefined || run.stdout.trim() === run.expected.trim(), red = p.red || (p.uncaught ? null : this.byLibrary()), x = red || p.uncaught || this.inThread() || (run.code && this.lang.beforeMain ? this.lang.beforeMain(this) : null);
    if (run.waiting) { card.status = 'waits_for_input'; card.why = 'the program waits for input'; card.stopped = this.spotOf(p.steps.length - 1); } else if (run.tooMuch) { card.status = 'too_much_memory'; card.why = `the program used more than ${run.tooMuch} MB of memory, so I stopped it`; card.stopped = this.spotOf(p.steps.length - 1); this.endless(true); } else if (run.timedOut) this.endless(); else if (x) this.thrown(x); else if (run.signal) { card.status = 'crash'; card.why = `the program was stopped by the system (signal ${run.signal})`; card.stopped = this.spotOf(p.steps.length - 1); } else if (!good && !(run.code && run.expected.trim().startsWith(run.stdout.trim()))) this.wrong(); else if (run.code) this.exit();
    if (red && x === red) this.given(red);
    this.finish();
    if (red && x === red && !run.timedOut && !run.waiting) { card.test = this.testName(red); card.status = 'test_failed'; if (card.test) card.why = `${card.test}: ${card.why}`; }
    return card;
  }
  /** Tools for tests call our functions, catch the errors, and end the program with an error number. The first error that left our functions like this */
  byLibrary() {
    const { p, run } = this;
    if (!run.code || run.signal || run.timedOut) return null;
    for (const x of p.throws.values()) {
      if (x.caught >= 0 || x.call < 0 || SKIPS.test(x.type) || (this.lang.exits(x) && !this.lang.isCheck(x))) continue;
      let c = p.calls[x.call];
      while (c && c.end >= 0 && !c.ok && c.parent >= 0 && !p.calls[c.parent].ok && p.calls[c.parent].end >= 0 && p.steps[p.calls[c.parent].last].event < c.end) c = p.calls[c.parent];
      if (c && c.end >= 0 && !c.ok && c.parent < 0 && c.fn && (this.s.get(c.site) || {}).kind === 'function') return x;
    }
    return null;
  }
  /** A red test: what the test gives to our code is meant to be like this. So the way may not end there. The last line of the tested code that had the value is more interesting, and most of all a check there that said no */
  given(x) {
    const { p, s, stops } = this, own = new Set();
    for (let c = p.calls[x.call]; c; c = p.calls[c.parent]) own.add(c.file);
    const k = stops.findIndex(q => q.made), q = stops[k], mine = stops.slice(0, k + 1).filter(q => q.step >= 0 && q.file && !own.has(q.file)), last = mine.findLast(q => q.decides) || mine[mine.length - 1];
    if (!q || !own.has(q.file) || !last) return;
    q.made = false; last.made = true;
    const site = p.steps[last.step].site, n = p.steps[last.step].call, home = s.functionOf(site), leaves = this.s.get(site) && /^return$/i.test((s.statement(site) || {}).name);
    let best = null;
    if (leaves && !last.decides) for (const w of s.list) {
      if (!w || w.kind !== 'line' || !/^(return|raise|throw)$/i.test(w.name) || s.functionOf(w.id) !== home || w.id === site) continue;
      const branch = s.get(w.up), check = branch && s.get(branch.up);
      if (!check || check.kind !== 'if' || !check.test || branch.kind !== 'branch' || s.inside(site, branch.id)) continue;
      const e = p.lastAt(check.id, p.endOf(last.step) + 1, n, [OP.t]);
      if (e >= 0 && this.t.valueAt(e) === (branch.name === 'yes' ? '0' : '1') && (!best || e > best.e)) best = { e, check, no: branch.name === 'yes' };
    }
    if (!best) return;
    last.made = false;
    const now = { e: best.e, call: n }, values = this.r.parts({ parts: [best.check.test], event: best.e, call: n }).map(y => `${y.text} = ${this.d.text(y.val, y.event, y.text, 30)}`).slice(0, 2).join(', ');
    stops.splice(stops.indexOf(last) + 1, 0, { kind: 'setting', made: true, why: `this check said ${best.no ? 'no' : 'yes'}${values ? `, with ${values}` : ''}`, step: p.stepOf[now.e], event: best.e, call: n, file: s.pathOf(best.check), line: best.check.line });
  }
  /** "tests/test_cart.py::CartTest::test_total" -> "CartTest.test_total". In JavaScript the name is the text before the function: test('adds two', () => …) */
  testName(x) {
    if (x.test) { const m = /^(\w+) \((.*?)\)?$/.exec(x.test); return short(m ? `${/^\w+\.(\w+)/.test(m[2]) ? m[2].split('.').filter(w => w !== m[1]).pop() + '.' : ''}${m[1]}` : x.test.split('::').slice(1).join('.') || x.test, 90); }
    let c = this.p.calls[x.call]; while (c && c.parent >= 0) c = this.p.calls[c.parent];
    const f = c && this.s.get(c.site), up = f && this.s.get(f.up), first = up && up.kind === 'call' && up.args[0] ? this.s.get(up.args[0][1]) : null;
    return first && first.kind === 'const' && first.value[0] === 's' ? short(JSON.parse(first.value.slice(1)), 90) : c && c.fn ? c.fn : '';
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
    card.exception = x.type; card.message = short(x.text, 300);
    if (raise && raise.kind === 'line' && raise.name === 'assert' && this.lang.isCheck(x)) this.assertion(now, raise);
    else if (own) { card.status = 'stopped_itself'; card.why = `nobody caught the exception ${x.type}${x.text ? ': ' + short(x.text, 200) : ''}`; this.decided(raise.id, now); } else if (this.lang.exits(x)) { this.exit(x); return; } else if (this.lang.isCheck(x) && this.checkCall(now)) { /* self.assertEqual(total, 16) */ } else this.lang.failure(this, now);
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
  kids(s) { return (s.kids || []).filter(k => { const q = this.s.get(k); return !q.silent && (!STATEMENTS.has(q.kind) || q.kind === 'function'); }); }       // silent: nobody notes it, like the "this" that Java adds by itself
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
  /** A function of a library checked something, and said no: assertEqual(cart.total(), 16),  expect(total).toBe(16) */
  checkCall(now) {
    const line = now.site && this.s.statement(now.site.id), all = line ? this.s.list.filter(q => q && q.kind === 'call' && q.line >= line.line && this.s.inside(q.id, line.id)) : [], own = all.find(q => /^(assert|expect|should|must|check|verify|fail|is[A-Z]|to[A-Z]|equals?$)/i.test(q.name)) || null;
    if (!own) return false;
    const { card, p } = this, parts = all.filter(q => q === own || this.s.inside(own.id, q.id) || this.s.inside(q.id, own.of || -1)).flatMap(q => q.args.map(a => a[1])).filter(k => { const q = this.s.get(k); return q && q.kind !== 'const' && q.kind !== 'function'; }), text = now.x.text.split('\n').filter(t => t.trim())[0] || '';
    card.status = 'stopped_itself'; card.why = `the check ${short(this.text(own.id), 80)} was not true${text ? ': ' + short(text, 120) : ''}`;
    const here = card.stopped && card.stopped.file, far = parts.find(k => this.r.ofSite(k, now.e, now.call).some(q => q.file && q.file !== here)), first = far || parts[0];      // the value that came from another file is more interesting
    if (first) this.useParts(first, now, true);
    for (const k of parts.filter(k => k !== first).slice(0, 2)) { const ways = this.r.ofSite(k, now.e, now.call), raw = this.r.valueOf(k, now.e, now.call); if (raw) card.bad.push({ name: short(this.text(k), 60), value: this.d.text(raw, now.e, this.text(k), 80) }); this.further.push(...ways); }
    return !!p;
  }
  // The values in a check: they are shown, and we follow the first one that was not written in the check itself
  useParts(site, now, show) {
    const parts = this.r.parts({ parts: [site], event: now.e, call: now.call }), ways = parts.map(q => this.r.ofSite(q.site, q.event + 1, q.call));
    if (show) this.card.bad = parts.slice(0, 3).map(q => ({ name: q.text, value: this.d.text(q.val, q.event, q.text) }));
    const good = w => w.length && !w[w.length - 1].lost && w[w.length - 1].kind !== 'new' && w[w.length - 1].kind !== 'counts', here = this.card.stopped && this.card.stopped.file, out = ways.findIndex(w => good(w) && w.some(q => q.file && q.file !== here));
    const best = out >= 0 && this.p.steps[now.n] && now.n === now.x?.step ? out : ways.findIndex(good);      // assert right == discount(total): the value that came from another file is more interesting
    if (best >= 0) { this.stops.push(...ways[best]); this.empties(); }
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
      const odd = this.lang.oddCheck && this.lang.oddCheck(this.r, up.test);
      this.stops.push({ kind: 'decided', event: e, site: up.id, call: now.call, step: p.stepOf[e], file: this.s.pathOf(up), line: up.line, ...(odd ? { kind: 'setting', why: odd, made: true } : {}) });
      if (odd) return;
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
    const s0 = this.s.get(last.site), s = s0.from ? this.s.get(s0.from) : s0, of = s.kind === 'call' ? (s.args[0] ? s.args[0][1] : s.of) : s.kind === 'attr' ? s.of : 0, inner = this.callIn(s, /^(len|size)$/), arg = inner || of, raw = arg && this.r.valueOf(arg, last.event + 1, last.call), x = raw && this.d.objectOf(raw);
    if (!x) return;
    last.made = false;
    if (!this.d.size(x, last.event)) { this.whyEmpty(x, last.event, this.text(arg), last.call); return; }
    const z = this.p.sizeAt(x, last.event);
    const by = z.cause >= 0 && z.cause !== x.born ? this.s.get(this.t.a[z.cause]) : null, other = by && by.of ? this.text(by.of) : '';
    if (other && other !== this.text(arg) && !/^\w+$/.test(other) && this.twoOwners(x, this.text(arg), other, by.of, { site: by.id, event: z.cause, call: this.p.callAt(z.cause) }, [{ kind: 'setting', why: `${other} gets another thing here`, step: this.p.stepOf[z.event], file: this.s.pathOf(by), line: by.line }])) return;
    if (by) this.stops.push({ kind: 'setting', name: this.text(arg), why: `${this.text(arg)} has ${z.val} ${z.val === 1 ? 'thing' : 'things'} since here`, made: true, step: this.p.stepOf[z.event], file: this.s.pathOf(this.s.get(this.t.a[z.cause])), line: this.s.get(this.t.a[z.cause]).line });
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
    const b = this.r.bornIn(x), s = b.site, main = !s && this.lang.id === 'java' ? p.calls.find(c => c.parent < 0 && c.fn === 'main' && c.args[0] && p.raw(c.args[0].val) === 'o' + x.id) : null;
    if (main) { put({ why: `${main.args[0].name} is empty, because the program was started without words behind its name`, step: p.stepOf[main.args[0].event] >= 0 ? p.stepOf[main.args[0].event] : main.first, file: main.file, line: main.line }); return; }
    if (!s) {
      if (b.put && b.put.rest) { put({ why: `nothing is left for ${name || 'it'} here`, step: p.stepOf[b.event], file: this.s.pathOf(b.put), line: b.put.line, made: true }); this.moreParts([b.put.rest], b); }
      return;
    }
    const at = { step: p.stepOf[b.event], file: this.s.pathOf(s), line: s.line };
    if (s.kind === 'comp') {
      const from = s.lists[0] && this.r.valueOf(s.lists[0][0], b.event, b.call), o = from && this.d.objectOf(from), checks = s.lists.flatMap(l => l[2] || []);
      if (o && LISTS.has(o.kind) && !this.d.size(o, b.event)) { put({ ...at, why: `${name || 'it'} is empty, because ${short(this.text(s.lists[0][0]), 30)} is empty`, made: false }); this.whyEmpty(o, b.event, this.text(s.lists[0][0]), b.call); return; }
      if (checks.length) { put({ ...at, why: `nothing passed the check ${short(this.text(checks[0]), 60)}`, made: true, decides: true }); this.moreParts(checks, b); return; }
      put({ ...at, why: `${name || 'it'} was made empty here` });
      return;
    }
    if (s.kind === 'call' && this.lang.emptyStream) { const n = this.stops.length; put({ ...at, why: `${name || 'it'} is empty, because nothing came out of this`, made: false }); if (this.lang.emptyStream(this, s.id, b.event, b.call)) return; this.stops.length = n; }
    if (s.kind === 'call' && s.name === 'filter') {
      const no = this.r.noMatch(s, p.lastAt(s.id, b.event, b.call, [OP.c]));
      put({ ...at, why: no.why.replace('found nothing', 'gave back nothing'), decides: true });
      if (no.site) this.moreParts([no.site], { event: no.event, call: no.call });
      return;
    }
    if (s.kind === 'build' && s.sizes) {                       // new int[n], and n is 0
      const k = s.sizes[0], n = this.s.get(k);
      put({ ...at, why: `${name || 'it'} is made here with the size 0`, made: n.kind === 'const' });
      if (n.kind !== 'const') this.follow(k, { e: b.event, call: b.call });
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
    const { strange } = this.lang, odd = word && b[k] && strange && !strange.test(b[k]) ? strange.exec(word) : null;
    if (odd) at += odd.index;                                  // "3[object Promise]": this part cannot be meant
    else if (word && b[k]) { let i = 0; while (i < word.length && word[i] === b[k][i]) i++; const digits = /[\d.]+$/.exec(word.slice(0, i)), more = /^[\d.]/.test(word.slice(i)) || /^[\d.]/.test(b[k].slice(i)); at += Math.min(digits && more ? i - digits[0].length : i, word.length - 1); }      // 58.32 and 58.4: the whole number is wrong, not only one digit
    let sum = 0, e = -1, off = 0;
    for (const q of p.prints) { if (t.op[q] !== OP.P) continue; const n = JSON.parse(t.valueAt(q)).length; if (sum + n > at) { e = q; off = at - sum; break; } sum += n; }
    const full = got.trimEnd(), rest = word ? '' : want.slice(full.length), ends = p.prints.filter(q => t.op[q] === OP.P).pop();
    if (!word && full && ends !== undefined && want.startsWith(full) && /^[^\S\n]*\S/.test(rest) && JSON.parse(t.valueAt(ends)).trim()) { e = ends; off = JSON.parse(t.valueAt(e)).trimEnd().length - 1; word = full.split(/\s+/).pop(); }       // the last line is only too short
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
    if (found.place !== undefined) { const f = x && this.d.field(x, String(found.place), now.e); if (x && this.changedInLoop(x, now)) return; if (f) { this.show(site, now); this.stops.push(...this.r.follow({ object: x.id, key: f.key, e: now.e })); this.goDeeper(found.text, found.off); this.letIn(); } return; }
    this.show(site, now);
    const bare = x && this.lang.noText ? this.lang.noText(this, x, this.text(site), JSON.parse(t.valueAt(e)), now) : null;
    if (bare) { this.stops.push({ kind: 'setting', made: true, ...bare }); return; }
    if (x && this.inList(x, site, found.text, found.off, now)) { this.letIn(); return; }
    if (s.kind === 'const') {
      this.decided(p.steps[n].site, now);
      if (!this.stops.length) this.stops.push({ kind: 'setting', made: true, why: `"${short(word, 40)}" is written in this line itself`, step: n, file: card.stopped.file, line: s.line });
      return;
    }
    this.follow(site, now);
    if (!this.stops.length) this.useParts(s.kind === 'choice' ? s.test : site, now, false);
    this.goDeeper(found.text, found.off);
    this.empties();
    this.letIn();
    this.twins(site, now);
    if (!this.fell()) this.chosen();
  }
  /** The value is a text that was put together: "01:tea". In which part is the wrong letter? Then we go on there */
  goDeeper(text, off) {
    for (let k = 0; k < 6; k++) {
      const last = this.stops[this.stops.length - 1], s0 = last && last.made && last.site ? this.s.get(last.site) : null, s = s0 && s0.from ? this.s.get(s0.from) : s0;
      if (!s || !['math', 'text', 'call'].includes(s.kind) || !text) return;
      const now = { e: last.event + 1, call: last.call }, found = this.deeper(s.id, text, off, now), length = this.stops.length;
      if (!found || (found.site === s.id && found.place === undefined)) return;
      if (found.place !== undefined) { const o = this.d.objectOf(this.raw(found.site, now) || 'u'), f = o && this.d.field(o, String(found.place), now.e); if (f) this.stops.push(...this.r.follow({ object: o.id, key: f.key, e: now.e })); } else this.follow(found.site, now);
      if (found.note) { last.kind = 'setting'; last.why = found.note; for (const q of this.stops) q.made = q === last; return; }
      if (this.stops.length === length) return;
      last.made = false; text = found.text; off = found.off;
    }
  }
  /** The variable was only set once. Is there a second one with the same name? Or does it get its value later? */
  twins(site, now) {
    const { p } = this, s = this.s.get(site), c = s.kind === 'name' ? p.owner(p.calls[now.call], s) : null, w = c && p.varAt(c, s.name, now.e), end = this.stops[this.stops.length - 1];
    if (!w || w.i > 0 || !end || !end.made) return;
    const put = o => { for (const q of this.stops) q.made = false; this.stops.push({ kind: 'setting', made: true, ...o }); };
    const later = p.varAt(c, s.name, 1e15), y = later && later.event > now.e ? p.calls[p.callAt(later.event)] : null;
    if (y && y.at < now.e && y.id !== now.call && y.woke && y.by >= 0) { const up = y.via >= 0 ? this.s.get(this.t.a[y.via]) : null; put({ why: `here ${y.fn === 'lambda' ? 'a function' : y.fn + '()'} starts, but nobody waits for it. ${s.name} gets its value later`, step: y.by, file: up ? this.s.pathOf(up) : p.steps[y.by].file, line: up ? up.line : p.steps[y.by].line }); return; }
    for (const name of c.vars.keys()) if (name.startsWith(s.name + ' (line ')) { const v = p.varAt(c, name, now.e); if (v && v.i > 0) { const line = +/\d+/.exec(name.slice(s.name.length))[0]; put({ why: `this line makes a second ${s.name}. The first one never changes`, step: p.steps.findIndex(q => q.line === line && q.file === c.file), file: c.file, line }); return; } }
  }
  /** switch without break: the program went on into the next case */
  fell() {
    const { p, t } = this;
    for (const stop of this.stops) {
      if (!stop.made || !stop.site) continue;
      for (let y = this.s.get(stop.site); this.lang.oddCheck && y && y.kind !== 'function'; y = this.s.get(y.up)) {      // if (door.locked = true)
        const up = this.s.get(y.up), odd = y.kind === 'branch' && up && up.kind === 'if' ? this.lang.oddCheck(this.r, up.test) : null, at = odd ? p.lastAt(up.id, stop.event, stop.call, [OP.t]) : -1;
        if (at < 0) continue;
        for (const z of this.stops) z.made = false;
        this.stops.push({ kind: 'setting', made: true, why: odd, step: p.stepOf[at], file: this.s.pathOf(up), line: up.line });
        return true;
      }
      let q = this.s.get(stop.site);
      while (q && !(q.kind === 'branch' && q.name === 'case') && q.kind !== 'function') q = this.s.get(q.up);
      if (!q || q.kind !== 'branch') continue;
      const e = p.lastAt(q.id, stop.event, stop.call, [OP.t]), begin = p.lastAt(q.up, stop.event, stop.call, [OP.s]);
      if (e < 0) continue;
      for (let i = e - 1; i > begin; i--) if (t.op[i] === OP.t && t.a[i] !== q.id && this.s.get(t.a[i]).up === q.up && p.callAt(i) === stop.call) {
        const n = p.stepOf[e], from = n >= 0 ? p.steps[n] : null;
        if (!from) return false;
        for (const y of this.stops) y.made = false;
        this.stops.push({ kind: 'setting', made: true, why: 'after this line there is no "break", so the program goes on into the next case', step: n, file: from.file, line: from.line });
        return true;
      }
    }
    return false;
  }
  /** return 'child': the word itself is right. A check decided that it was this one and not the other */
  chosen() {
    const { p, t } = this, last = this.stops[this.stops.length - 1], s = last && last.made && last.site ? this.s.get(last.site) : null, from = s && s.from ? this.s.get(s.from) : s;
    if (!from || last.name === undefined) return;
    if (from.kind === 'choice') {
      const y = p.lastAt(from.test, last.event + 1, last.call, [OP.t]), q = y >= 0 ? this.s.get(from.parts[t.valueAt(y) === '1' ? 0 : 1]) : null;
      if (q && q.kind === 'const') { last.made = false; this.useParts(from.test, { e: last.event, call: last.call }, false); if (!this.stops.some(z => z.made)) last.made = true; }
      return;
    }
    if (from.kind !== 'const' || last.name !== 'return') return;
    const line = this.s.statement(from.id), inside = [];
    for (let q = line; q && q.kind !== 'function' && q.kind !== 'module'; q = this.s.get(q.up)) { const up = this.s.get(q.up); if (q.kind === 'branch' && up && up.kind === 'if') inside.push(up); }
    // return State.OPEN inside "case WARNED": the value in the switch decided it
    let part = this.s.get(last.site);
    while (part && !['function', 'module'].includes(part.kind) && !(part.kind === 'branch' && part.name === 'case') && !(part.kind === 'branch' && (this.s.get(part.up) || {}).kind === 'if')) part = this.s.get(part.up);
    const which = part && part.name === 'case' ? this.s.get(part.up) : null, on = which && (which.value || which.of || which.test);
    if (on && this.s.get(on).kind !== 'const') {
      const e = p.lastAt(part.id, last.event, last.call, [OP.t]), way = e >= 0 ? this.r.ofSite(on, e, last.call) : [];
      if (way.some(q => q.made)) { last.made = false; this.stops.push({ kind: 'setting', made: false, why: `${this.text(on)} was ${this.d.text(this.r.valueOf(on, e, last.call), e)}, so it was this case`, step: p.stepOf[e], file: this.s.pathOf(which), line: which.line }, ...way); return; }
    }
    // the check around it said yes. Or the last check before it said no, and its line would have given back something else
    const fn = this.s.functionOf(line.id), others = this.s.list.filter(q => q && q.kind === 'if' && this.s.functionOf(q.id) === fn && !inside.includes(q)).map(q => ({ q, e: p.lastAt(q.id, last.event, last.call, [OP.t]) })).filter(z => z.e >= 0).sort((a, b) => b.e - a.e), check = inside.length ? { q: inside[0], e: p.lastAt(inside[0].id, last.event, last.call, [OP.t]) } : others[0];
    if (!check || check.e < 0) return;
    last.made = false;
    this.stops.push({ kind: 'setting', made: true, why: `this check said ${t.valueAt(check.e) === '1' ? 'yes' : 'no'}, so it was ${this.d.text(last.val, last.event)}`, step: p.stepOf[check.e], file: this.s.pathOf(check.q), line: check.q.line });
    for (const q of this.r.parts({ parts: [check.q.test], event: check.e, call: last.call })) this.further.push(...this.r.ofSite(q.site, q.event + 1, q.call));
  }
  /** let user = null; … user.name: another line gives it a value, but this line did not run before */
  notYet(now) {
    const { p } = this, last = this.stops[this.stops.length - 1], s = last && last.made && last.site ? this.s.get(last.site) : null;
    if (!s || s.kind !== 'name' || !s.set || !/^[nU]$/.test(last.val || '') || !(s.empty || (s.from && this.s.get(s.from).kind === 'const'))) return;
    const c = p.owner(p.calls[last.call], s), other = this.s.list.filter(q => q && q.kind === 'name' && q.set && q.name === s.name && q.id !== s.id && q.file === s.file && (q.scope === s.scope || q.scope === 'f') && !(q.from && this.s.get(q.from).kind === 'const' && /^[nU]$/.test(this.s.get(q.from).value)));
    if (!c || !other.length || other.some(q => p.lastAt(q.id, now.e, -1, [OP.w]) >= 0)) return;
    const q = other[0], f = this.s.functionOf(q.id), home = this.s.functionOf(f.up), plan = f.kind === 'function' && home && home.kind === 'function' ? p.calls.findLast(y => y.site === home.id && y.by >= 0 && y.at < now.e) : null;
    last.made = false;
    this.stops.push({ kind: 'setting', made: !plan, why: `${s.name} gets its value here, but this line did not run before`, step: -1, file: this.s.pathOf(q), line: q.line });
    if (plan) { const up = plan.via >= 0 ? this.s.get(this.t.a[plan.via]) : null; this.stops.push({ kind: 'setting', made: true, why: `${plan.fn}() only makes a plan for later. The program does not wait for it`, step: plan.by, file: up ? this.s.pathOf(up) : p.steps[plan.by].file, line: up ? up.line : p.steps[plan.by].line }); }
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
    const { squeeze } = this.lang;
    if (squeeze) { off = squeeze(text.slice(0, off)).length; text = squeeze(text); }
    const star = args.findIndex(a => a[0] === '*');
    if (star >= 0 && k >= star) { const o = this.d.objectOf(this.raw(args[star][1], now) || 'u'); return o ? { site: args[star][1], text: '', off: 0, place: k - star } : null; }
    if (k >= args.length) k = args.length - 1;
    if (this.lang.places && this.lang.places(this, c.site, now)) {       // printf() writes its text in small pieces
      const end = p.prints.filter(q => q > e).findIndex(q => { for (let i = e + 1; i < q; i++) if (t.op[i] !== OP.P && t.op[i] !== OP.E) return true; return false; }), later = p.prints.filter(q => q > e), rest = end < 0 ? later : later.slice(0, end), words = q => (t.op[q] === OP.P ? JSON.parse(t.valueAt(q)) : '');
      off += order.slice(0, -1).map(words).join('').length;
      return this.deeper(c.site.id, [...order, ...rest].map(words).join(''), off, now, c.site);
    }
    return this.deeper(this.lang.oneText ? c.site.id : args[k] && args[k][1], text, off, now, c.site);
  }
  deeper(site, text, off, now, all) {
    for (let deep = 0; site && deep < 6; deep++) {
      const s = this.s.get(site), whole = s === all, args = s.kind === 'call' ? s.args : [];       // console.log(a, b): one text for all parts
      const places = this.lang.places && s.kind === 'call' ? this.lang.places(this, s, now) : null, m = places && new RegExp('^' + places.pattern, 'd').exec(text);
      if (m) {                                                 // printf("%s: %.2f", a, b): the text says exactly which value stands where
        const g = m.indices.findIndex((q, i) => i > 0 && q && q[1] > off);
        if (g < 0 || m.indices[g][0] > off) { const fmt = places.of; return { site: fmt, text, off }; }      // the wrong letter stands between the values
        off -= m.indices[g][0]; text = m[g]; site = places.sites[g - 1]; continue;
      }
      if (s.kind === 'call' && s.name === 'join' && !whole) {  // which thing of the list?
        const list = [s.of, args[0] && args[0][1]].find(q => q && LISTS.has((this.d.objectOf(this.raw(q, now) || 'u') || {}).kind)), o = list && this.d.objectOf(this.raw(list, now));
        let from = 0;
        for (const f of o ? this.d.fields(o, now.e, 2000) : []) { const v = this.d.parse(this.p.raw(f.val)), w = this.lang.squeeze ? this.lang.squeeze(v.plain !== undefined ? v.plain : v.text) : v.plain !== undefined ? v.plain : v.text, i = text.indexOf(w, from); if (i < 0) break; if (i + w.length > off) return { site: list, text: w, off: Math.max(0, off - i), place: this.t.words[f.key] }; from = i + w.length; }
      }
      if (!whole && s.kind !== 'text' && !(s.kind === 'math' && s.name === '+' && (this.raw(site, now) || '')[0] === 's') && !(s.kind === 'call' && /^(str|format|join|String|toString|valueOf|fixed|toFixed)$/.test(s.name)) && !(s.kind === 'math' && s.name === '%' && (this.raw(site, now) || '')[0] === 's')) break;
      const parts = whole ? args.map(a => a[1]) : s.kind === 'call' ? [...(s.name === 'format' || s.name === 'str' || s.name === 'String' || s.name === 'valueOf' ? [] : [s.of]), ...s.args.map(a => a[1])] : s.name === '%' ? this.r.parts({ parts: [s.parts[1]], event: now.e, call: now.call }).map(q => q.site) : s.parts;
      let from = 0, best = 0, lost = 0;                        // the parts stand one after the other in the text. lost: a part that we cannot find there, for example an object
      for (const q of parts || []) {
        const v = this.shown(q, now);
        if (v === null || v === '') continue;
        const i = text.indexOf(v, from);
        if (i < 0) { if (!lost && this.s.get(q).kind !== 'const') lost = q; continue; }
        if (i > off) { if (lost || best) break; best = q; break; }
        best = q; lost = 0;
        if (i + v.length > off) { off = Math.max(0, off - i); text = v; break; }
        from = i + v.length;
      }
      if (lost) { const y = this.d.objectOf(this.raw(lost, now) || 'u'); return y && this.lang.inText ? { site: lost, text: '', off: 0, note: this.lang.inText(this.text(lost), y) } : { site: lost, text, off }; }
      if (!best) break;
      site = best;
    }
    return site ? { site, text, off } : null;
  }
  /** print(numbers): which thing in the list is the wrong one? */
  inList(x, site, text, off, now) {
    const { d, r } = this, all = this.lang.written ? this.lang.written(d, 'o' + x.id, now.e) : null, found = all && text ? all.leaves.find(q => q.to > off) || all.leaves[all.leaves.length - 1] : null, name = this.text(site);
    if (this.changedInLoop(x, now)) return true;
    if (!found || !all.text || (all.text !== text.trim() && !text.includes(all.text))) return false;
    // the same list stands at two places: [[0] * 3] * 3
    for (let i = 0; i + 1 < found.path.length; i++) {
      const { object: o, key } = found.path[i], inner = d.objectOf(this.p.raw(this.p.fieldAt(o, key, now.e).val)), twin = d.fields(o, now.e, 200).find(f => f.key !== key && this.p.raw(f.val) === 'o' + inner.id);
      if (twin) { const way = r.follow({ object: inner.id, key: found.path[i + 1].key, e: now.e }), b = r.bornIn(o); if (way.length > 0 && b.site) { this.stops.push({ kind: 'setting', made: true, why: `${r.nameOf(o, key)} and ${r.nameOf(o, twin.key)} are the same ${this.lang.boxName(inner.kind)} since here`, step: this.p.stepOf[b.event], file: this.s.pathOf(b.site), line: b.site.line }, ...way.map(s => ({ ...s, made: false }))); return true; } }
    }
    const last = found.path[found.path.length - 1];
    this.card.bad.unshift({ name: short(name + found.path.map(q => r.nameOf(q.object, q.key)).join(''), 50), value: found.text });
    const way = r.follow({ object: last.object.id, key: last.key, e: now.e }), leaf = d.parse(this.p.raw((this.p.fieldAt(last.object, last.key, now.e) || {}).val) || 'u');
    if (!this.twoNames(x, name, way, now, site)) { this.stops.push(...way); if (leaf.plain !== undefined) this.goDeeper(this.lang.squeeze ? this.lang.squeeze(leaf.plain) : leaf.plain, Math.max(0, off - found.from - 1)); }
    return this.stops.length > 0;
  }
  // ordered = numbers; ordered.sort(): both names belong to the same list
  twoNames(x, name, way, now, site) {
    const by = way.find(s => s.site && ['inside', 'moved', 'put'].includes(s.kind) || (s.site && this.s.get(s.site).kind === 'item')), at0 = by && this.s.get(by.site), of = at0 && (at0.kind === 'call' && !at0.method ? (at0.args[0] || [])[1] : at0.of), other = of ? this.text(of) : '', c = by && this.p.calls[by.call];
    if (!by || !other || !c) return false;
    if (by.call !== now.call) {                                // a function changed it. Did this name have the list before that?
      const at = this.s.get(site), old = at.kind === 'name' ? this.p.varAt(this.p.owner(this.p.calls[now.call], at) || this.p.calls[now.call], at.name, now.e) : null;
      if (!old || old.event > by.event || !/^\w+$/.test(other)) return false;
    } else if (other === name) return false;
    if (!/^\w+$/.test(other)) return this.twoOwners(x, name, other, of, by, way);
    const w = this.p.varAt(c, other, by.event), s = w && w.site > 0 ? this.s.get(w.site) : null, from = s && s.from ? this.s.get(s.from) : null;
    if (!from || this.p.raw(w.val) !== 'o' + x.id || !['name', 'attr', 'item'].includes(from.kind)) return false;
    this.stops.push({ kind: 'setting', made: true, why: `${other} and ${this.s.text(from)} are two names for the same ${this.lang.boxName(x.kind, x.type)} since here`, step: this.p.stepOf[w.event], file: this.s.pathOf(s), line: s.line }, ...way.map(q => ({ ...q, made: false })));
    return true;
  }
  // work = copy.copy(start); work["numbers"].append(3): the list inside belongs to both
  twoOwners(x, name, other, of, by, way) {
    const { p, r, d } = this, s = this.s.get(of), e = p.lastAt(of, by.event + 1, by.call, [OP.a]);
    if (e < 0 || (s.kind !== 'item' && s.kind !== 'attr')) return false;
    const box = p.objects.get(this.t.on[e]), f = box && p.fieldAt(box, this.t.key[e], e);
    if (!f || p.raw(f.val) !== 'o' + x.id || f.cause !== box.born) return false;
    const b = r.bornIn(box);
    const spread = b.site && b.site.kind === 'build' && (b.site.names || []).includes('...');
    if (!b.site || !(b.site.kind === 'call' || spread) || ![...p.objects.values()].some(q => q !== box && d.fields(q, b.event, 200).some(g => p.raw(g.val) === 'o' + x.id && g.event < box.born))) return false;
    this.stops.push({ kind: 'setting', made: true, why: `${spread ? 'this line' : b.site.name + '()'} made a new ${this.lang.boxName(box.kind)}, but what is inside was not copied: ${other} and ${name} are the same ${this.lang.boxName(x.kind)} since here`, step: p.stepOf[b.event], file: this.s.pathOf(b.site), line: b.site.line }, ...way.map(q => ({ ...q, made: false })));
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
        if (up.kind === 'if') { const t = p.lastAt(up.id, e, call, [OP.t]); if (t >= 0) out.push({ kind: 'decided', ...at, step: p.stepOf[t] }); } else if (loop) out.push({ kind: 'setting', why: `this loop ran ${loop.late ? 'more than ' : ''}${loop.rounds.length} ${loop.rounds.length === 1 ? 'time' : 'times'}`, ...at, step: loop.rounds[0] });
      }
    }
    return out;
  }
  /** for n in numbers: numbers.remove(n)   The loop then jumps over things */
  changedInLoop(x, now) {
    const { p, t } = this;
    for (let i = 0; i < x.sizes.length; i += 3) {              // numbers.forEach(n => numbers.splice(…))
      const e = x.sizes[i], why = x.sizes[i + 2], y = why >= 0 && why !== x.born && e < now.e ? p.calls[p.callAt(why)] : null, up = y && y.via >= 0 && !y.own_ ? this.s.get(t.a[y.via]) : null;
      if (!up || !up.method || !/^(forEach|map|filter|reduce|some|every)$/.test(up.name) || this.r.valueOf(up.of, y.via, y.parent) !== 'o' + x.id) continue;
      const q = this.s.get(t.a[why]);
      this.stops.push({ kind: 'setting', made: true, why: `${this.text(up.of)} changes here, while ${up.name}() still goes through it. So it jumps over things`, step: p.stepOf[e], file: this.s.pathOf(q), line: q.line }, { kind: 'setting', made: false, why: `${up.name}() goes through the same list`, step: y.by, file: this.s.pathOf(up), line: up.line });
      return true;
    }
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
  shown(site, now) { const raw = this.raw(site, now); if (raw === null) return null; if (this.lang.squeeze) { const w = this.lang.written(this.d, raw, now.e); if (w) return w.text; } const v = this.d.parse(raw); return v.plain !== undefined ? v.plain : v.kind === 'object' ? this.d.text(raw, now.e, '', 200) : v.text; }

  // ---------------------------------------------------------------- the program did not end

  endless(quiet) {
    const { card, p, t } = this, last = p.steps.length - 1;
    if (!quiet) { card.status = 'never_ends'; card.why = 'the program did not end'; }
    if (last < 0) return;
    card.stopped = this.spotOf(last);
    const locks = quiet ? [] : (this.run.locks || []).filter(q => this.s.files[q[2]]);
    if (locks.length) {                                        // two threads, and each of them has the lock that the other one needs
      card.status = 'still_waits'; card.why = `${locks.length === 2 ? 'two' : locks.length} threads wait for each other, so none of them can go on: ${locks.map(q => `${q[0]} needs the lock that ${q[1]} holds`).join(', and ')}`;
      this.stops.push(...locks.map(q => { const file = this.s.files[q[2]].path, step = p.steps.findLastIndex(y => y.line === q[3] && y.file === file); return { kind: 'setting', made: false, why: `${q[0]} waits here for the lock of ${q[1]}`, step, file, line: q[3] }; }));
      const at = this.stops[this.stops.length - 1]; at.made = true; card.stopped = this.spot(at.file, at.line, at.step < 0 ? last : at.step);
      return;
    }
    if (!quiet && this.run.alive && p.open < 0) {              // no line of the program was running: something from outside keeps it alive
      const by = [...new Set(this.run.alive.map(n => (/^Timeout|^Immediate/.test(n) ? 'a timer' : /Server/.test(n) ? 'a server that listens' : /Socket|TCP|HTTP|TLS/.test(n) ? 'an open connection' : /^FS/.test(n) ? 'a file that is watched' : /Process/.test(n) ? 'another program' : /^pool /.test(n) ? 'a thread pool that nobody closed' : /^thread /.test(n) ? `the thread ${n.slice(7)}` : '')).filter(Boolean))];
      card.status = 'still_waits'; card.why = `all lines are done, but the program does not end${by.length ? `: ${by.join(' and ')} keeps it alive` : ''}`;
      if (this.lang.alive) this.lang.alive(this);
      return;
    }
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
    const l = best, s = this.s.get(l.site), rounds = l.rounds, from = rounds[Math.max(0, rounds.length - 9)], lines = new Map();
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
  selfCalls(n) {                                               // the first call gave the first value: it can be the strange one
    const { p } = this, c = p.calls[p.steps[n].call], same = [];
    for (let x = c; x; x = p.calls[x.parent]) { if (!same.length || p.calls[same[0]].fn === x.fn) same.push(x.id); if (same.length > 40) break; }
    const seen = [];
    for (let x = c, k = 0; x && k < 40; x = p.calls[x.parent], k++) seen.push(x.site);
    if (seen.length < 20 || new Set(seen).size > 6) return null;
    const x = p.calls[same[0]], from = p.calls[same.find(id => p.calls[id].parent >= 0)];
    for (const a of x.args.filter(q => q.name !== this.lang.self).slice(0, 2)) { const list = same.slice(0, 4).map(id => p.calls[id].args.find(q => q.name === a.name)).filter(Boolean).map(q => this.d.text(p.raw(q.val), q.event, a.name, 24)); this.card.bad.push({ name: a.name, value: list[0], note: list.length > 2 ? `before: ${list.slice(1).join(', ')}` : '' }); }
    const start = p.calls[same.find(id => p.calls[id].parent < 0 || p.calls[p.calls[id].parent].fn !== x.fn)] || p.calls.find(q => q.fn === x.fn && q.parent >= 0 && p.calls[q.parent].fn !== x.fn);
    for (const a of start ? start.args.filter(q => q.name !== this.lang.self) : []) this.further.push(...this.r.follow({ call: start.id, name: a.name, e: a.event }));
    return from.by >= 0 ? [{ kind: 'setting', why: `${x.fn}() calls itself here`, step: from.by, file: p.steps[from.by].file, line: from.via >= 0 ? this.s.get(this.t.a[from.via]).line : p.steps[from.by].line, made: true }] : null;
  }

  // ---------------------------------------------------------------- the end: stops become lines of the card

  finish() {
    const { card, p } = this, key = x => x.file + ':' + x.line, seen = new Map(), line = s => { const o = this.spot(s.file, s.line, s.step), v = s.val === undefined || s.val === null ? undefined : short(this.d.text(s.val, s.event, s.name, 50), 60); return { ...o, kind: s.kind === 'setting' ? 'set' : s.kind, why: words.stop(s, v), made: !!s.made }; };
    if (/^(crash|wrong_output)$/.test(card.status)) { if (this.lang.after) this.lang.after(this); often(this); }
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
    const hid = swallowed(this, [...this.stops, ...more]);
    if (hid) { const o = line(hid), old = card.chain.find(q => key(q) === key(o)); for (const q of card.chain) q.made = false; if (old) Object.assign(old, o); else { seen.set(key(o), o); card.chain.push(o); } card.born = { file: o.file, line: o.line, text: o.text }; }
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
