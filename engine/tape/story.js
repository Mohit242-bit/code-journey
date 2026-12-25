'use strict';
// Tells every step in one simple sentence, and gives the short notes beside the code. Only rules, no AI: every word comes from the diary or from the source text.
// A sentence is a list of parts: a text, or [kind, text] with kind 'code', 'yes', 'no', 'bad'.
const { OP } = require('./read');
const { short, LISTS, quote } = require('./data');

const code = t => ['code', t];
const joined = list => list.flatMap((x, i) => (i ? [i === list.length - 1 ? ' and ' : ', ', x] : [x]));

class Story {
  constructor(play, data, trail, card, about) { this.p = play; this.d = data; this.r = trail; this.t = play.tape; this.s = play.sites; this.card = card; this.about = about; this.lang = data.lang; }

  events(n, f) { const { p } = this, c = p.steps[n].call, end = p.endOf(n); for (let e = p.steps[n].event; e <= end; e++) if (p.stepOf[e] === n) f(e, this.t.op[e]); void c; }

  // ---------------------------------------------------------------- what is changed in this step?

  /** [{ name, now, old, event, kind }]: variables that got a value */
  writes(n) {
    const out = [], { p, t } = this;
    this.events(n, (e, o) => {
      if (o !== OP.w) return;
      const s = this.s.get(t.a[e]), c = p.owner(p.calls[p.steps[n].call], s);
      if (s.name === this.lang.self && s.scope === 'l') return;       // after super(…): the object itself was not changed
      if (!c) { if (s.scope === 'k' && t.valueAt(e)[0] !== 'k') out.push({ name: s.name, now: this.d.value(t.valueAt(e), e, s.name), old: null, event: e, site: s, raw: t.valueAt(e) }); return; }
      const w = p.varAt(c, s.name, e), before = w && w.i > 0 ? p.varAt(c, s.name, e - 1) : null, raw = t.valueAt(e);
      if (raw[0] === 'k' || raw[0] === 'm' || (raw === 'U' && s.empty && n > 0 && p.steps[n].how === 'enter') || (raw === 'u' && p.steps[n].how !== 'line' && !/^del\b/.test(this.s.line(s)))) return;
      if (before && p.stepOf[before.event] === n && before.val >= 0 && p.raw(before.val) === raw && out.some(q => q.name === s.name)) return;       // a pattern gives the same value two times
      out.push({ name: s.name, now: this.d.value(raw, p.endOf(n), s.name), old: before && before.val >= 0 ? this.d.value(p.raw(before.val), p.steps[n].event - 1, s.name) : null, event: e, site: s, raw, oldRaw: before ? p.raw(before.val) : null });
    });
    return out;
  }
  /** Changes inside lists, dictionaries and objects, together for each of them */
  changes(n) {
    const by = new Map(), { p, t } = this;
    this.events(n, (e, o) => {
      if (o !== OP.o && o !== OP.d && o !== OP.z) return;
      const x = p.objects.get(t.a[e]);
      if (!x || x.kind === 'other' || (o === OP.z && x.kind === 'object') || (x.born >= p.steps[n].event && x.kind !== 'object')) return;
      const key = o === OP.z ? -1 : t.key[e] >= 0 ? t.key[e] : t.val[e], entry = o === OP.z ? p.sizeAt(x, e) : p.fieldAt(x, key, e);
      if (!entry || entry.event !== e || entry.cause === x.born) return;
      let c = by.get(x.id);
      if (!c) by.set(x.id, c = { object: x, keys: [], cause: entry.cause, event: e });
      if (o !== OP.z && !c.keys.includes(key)) c.keys.push(key);
    });
    return [...by.values()].map(c => ({ ...c, name: this.nameOf(c.object, n, c.cause) }));
  }
  // How does this line call the thing? "self.items", "ages", or "a list"
  nameOf(x, n, cause) {
    const { p, t } = this, raw = 'o' + x.id, good = s => s && s.line === s.endLine && ['name', 'attr', 'item'].includes(s.kind) && this.s.text(s).length <= 40;
    if (cause >= 0) {
      const s = this.s.get(t.a[cause]), of = s && s.of ? this.s.get(s.of) : null;
      if (good(of) && this.r.valueOf(of.id, cause + 1, p.callAt(cause)) === raw) return this.s.text(of);
      if (good(of) && s.set && of.free && !this.r.valueOf(of.id, cause + 1, p.callAt(cause))) return this.s.text(of);       // module.exports = …: module itself is not ours, so its value is not in the diary
    }
    let name = '';
    this.events(n, (e, o) => { if (!name && (o === OP.v || o === OP.a) && p.raw(t.val[e]) === raw) { const s = this.s.get(t.a[e]); if (good(s)) name = this.s.text(s); } });
    if (name) return name;
    for (const c of this.d.open(n).slice(0, 1)) for (const v of c.vars.keys()) { const w = p.varAt(c, v, p.endOf(n)); if (w && p.raw(w.val) === raw) return v; }
    return '';
  }
  placeName(c, key) { const name = c.name || this.lang.kindOf('o', c.object), k = this.t.words[key]; return ['object', 'class', 'error', 'enum'].includes(c.object.kind) ? `${name}.${k}` : `${name}[${LISTS.has(c.object.kind) ? k : short(this.d.keyText(k, c.event), 30)}]`; }

  changeWords(c, n) {
    const { p, d } = this, x = c.object, from = p.steps[n].event - 1, to = p.endOf(n), name = c.name || this.lang.kindOf('o', x), was = key => { const f = p.fieldAt(x, key, from); return f && f.val >= 0 ? p.raw(f.val) : null; }, is = key => { const f = p.fieldAt(x, key, to); return f && f.val >= 0 ? p.raw(f.val) : null; };
    const val = (raw, e, key) => code(short(d.text(raw, e, x.kind === 'object' || x.kind === 'dict' ? this.plainKey(x, key) : ''), 70)), blind = c.cause < 0 ? [' I did not see who did it.'] : [];
    if (LISTS.has(x.kind)) {
      const a = d.size(x, from), b = d.size(x, to), keys = c.keys.map(k => +this.t.words[k]).filter(k => k < b), all = `Now it has ${b} ${b === 1 ? 'thing' : 'things'}.`;
      const same = i => { const k = p.key(String(i)); return k !== undefined && was(k) === is(k); };
      if (b === a + 1 && keys.length === 1 && keys[0] === a) return [code(name), ' gets ', val(is(p.key(String(a))), to), ' at the end. ' + all, ...blind];
      if (b === a - 1 && !keys.length) { const k = p.key(String(a - 1)), old = k !== undefined && was(k); return [code(name), ' loses its last thing', ...(old ? [', ', val(old, from)] : []), b ? '. ' + all : '. Now it is empty.', ...blind]; }
      if (b === a - 1 && a < 60) { let i = 0; while (i < b && same(i)) i++; const old = was(p.key(String(i))); if (old) return [code(name), i ? ` loses thing number ${i}, ` : ' loses its first thing, ', val(old, from), '. ' + all, ...blind]; }
      if (b === a + 1 && a < 60) { let i = 0; while (i < a && same(i)) i++; const v = is(p.key(String(i))); if (v) return [code(name), i ? ` gets ` : ' gets ', val(v, to), i ? ` at place ${i}. ` : ' at the beginning. ', all, ...blind]; }
      if (a === b && keys.length === 1) { const k = c.keys.find(q => +this.t.words[q] === keys[0]), old = was(k); return [code(`${name}[${keys[0]}]`), ...(old && old !== is(k) ? [' changes from ', val(old, from), ' to ', val(is(k), to)] : [' is now ', val(is(k), to)]), '.', ...blind]; }
      if (a === b && keys.length === 2) return [code(`${name}[${keys[0]}]`), ' is now ', val(is(p.key(String(keys[0]))), to), ' and ', code(`${name}[${keys[1]}]`), ' is now ', val(is(p.key(String(keys[1]))), to), '.', ...blind];
      return [code(name), b ? ' is now ' : ' is empty now', ...(b ? [code(d.object(x, to, 80))] : []), '.', ...blind];
    }
    if (x.kind === 'set') {
      const more = c.keys.filter(k => is(k)), less = c.keys.filter(k => !is(k)), text = k => code(short(d.keyText(this.t.words[k], to), 40));
      if (more.length + less.length > 4) return [code(name), ' is now ', code(d.object(x, to, 80)), '.', ...blind];
      return [code(name), ...(more.length ? [' gets ', ...joined(more.map(text))] : []), ...(less.length ? [more.length ? ' and loses ' : ' loses ', ...joined(less.map(text))] : []), '.', ...blind];
    }
    if (c.keys.length > 3) return [code(name), d.fields(x, to, 1).length ? ' is now ' : ' is empty now', ...(d.fields(x, to, 1).length ? [code(d.object(x, to, 80))] : []), '.', ...blind];
    return c.keys.flatMap((k, i) => {
      const old = was(k), now = is(k), place = code(this.placeName(c, k)), gap = i ? [' '] : [];
      if (!now) return x.kind === 'dict' ? [...gap, code(name), ' loses the key ', code(short(d.keyText(this.t.words[k], to), 30)), ...(old ? [' (it was ', val(old, from, k), ')'] : []), '.'] : [...gap, place, ' is gone now.'];
      return [...gap, place, ...(old && old !== now && !this.isBig(old) ? [' changes from ', val(old, from, k), ' to ', val(now, to, k)] : [' is now ', val(now, to, k)]), '.'];
    }).concat(blind);
  }
  plainKey(x, key) { if (key === undefined) return ''; const k = this.t.words[key]; if (x.kind !== 'dict') return k; const v = this.d.parse(k); return v.plain || ''; }
  isBig(raw) { const x = this.d.objectOf(raw); return !!x; }

  // ---------------------------------------------------------------- "i < 3" with its values: "2 < 3"

  /** The text of an expression, with the values that its names had. null if it is long or on more than one line */
  fill(site, n, before) {
    const { p, t } = this, s = this.s.get(site), whole = s && this.s.files[s.file];
    if (!s || !whole || s.line !== s.endLine) return null;
    const call = p.steps[n].call, end = before === undefined ? p.endOf(n) + 1 : before, line = whole.lines[s.line - 1] || '', cuts = [];
    const go = k => {
      if (!k || k.line !== s.line || k.endLine !== s.line) return;
      if (['name', 'attr', 'item', 'call'].includes(k.kind)) {
        const e = p.lastAt(k.id, end, call, [OP.v, OP.a]), raw = e >= 0 ? p.raw(t.val[e]) : null, x = raw && this.d.objectOf(raw);
        if (raw && raw[0] !== 'k' && raw[0] !== 'm' && !(x && (x.kind === 'other' || x.kind === 'class' || x.kind === 'object')) && p.stepOf[e] > n - 400) { const v = this.d.text(raw, e, k.kind === 'name' || k.kind === 'attr' ? k.name : '', 24); if (v.length <= 32) { cuts.push([k.col, k.endCol, v]); return; } }
        if (k.kind !== 'call') return;
        for (const a of k.args) go(this.s.get(a[1]));
        return;
      }
      if (k.augment) {                                         // i++ gives the old value, ++i the new one
        const q = /(\+\+|--)$/.test(this.s.text(k)) ? k.parts[0] : k.id, e = p.lastAt(q, end, call, [OP.v, OP.a]);
        if (e >= 0) cuts.push([k.col, k.endCol, this.d.text(p.raw(t.val[e]), e, '', 24)]);
        return;
      }
      for (const q of k.parts || []) go(this.s.get(q));
      if (k.test) go(this.s.get(k.test));
    };
    go(s);
    let out = '', at = s.col;
    for (const [a, b, v] of cuts.sort((x, y) => x[0] - y[0])) { if (a < at) continue; out += line.slice(at, a) + v; at = b; }
    out += line.slice(at, s.endCol);
    return { text: out.trim(), plain: line.slice(s.col, s.endCol).trim(), any: cuts.length > 0 };
  }
  /** The question of an "if" or a loop in this step: { site, ok, text, filled } */
  check(n) {
    const { p, t } = this;
    let found = null;
    this.events(n, (e, o) => { if (o === OP.t) { const s = this.s.get(t.a[e]); if (s.kind === 'if' || s.kind === 'while' || (s.kind === 'line' && s.name === 'assert')) found = { site: s, ok: t.valueAt(e) === '1', event: e }; } });
    if (!found) return null;
    const f = this.fill(found.site.test, n, found.event);
    void p;
    const test = this.s.get(found.site.test);
    if (!test) return { ...found, plain: true, text: '', filled: null };       // the recording does not know the question
    if (found.site.kind === 'while' && (test.kind === 'const' || (found.site.name === 'do' && t.op[found.event - 1] === OP.s))) return { ...found, plain: true, text: '', filled: null };       // while (true), and the first round of do { … } while: nothing is asked
    return { ...found, text: f ? f.plain : this.s.text(this.s.get(found.site.test)), filled: f && f.any && f.text !== f.plain ? f.text : null };
  }
  printed(n) { let out = '', err = ''; this.events(n, (e, o) => { if (o === OP.P) out += JSON.parse(this.t.valueAt(e)); else if (o === OP.E) err += JSON.parse(this.t.valueAt(e)); }); return { out, err }; }

  // ---------------------------------------------------------------- loops and calls

  loopsAt(n) {                                                 // the loops around this step, the inner one first
    const { p } = this, s = p.steps[n], out = [];
    this.byCall = this.byCall || p.loops.reduce((m, l) => { const x = m.get(l.call); if (x) x.push(l); else m.set(l.call, [l]); return m; }, new Map());
    for (const l of this.byCall.get(s.call) || []) if (l.rounds.length && l.rounds[0] <= n && n <= this.endOfLoop(l)) out.push(l);
    return out.reverse();
  }
  endOfLoop(l) {
    if (l.last >= 0) return l.last;
    if (l.stop !== undefined) return l.stop;
    const { p } = this;
    let n = l.rounds[l.rounds.length - 1];
    for (let q = p.next[n]; q >= 0 && (this.s.inside(p.steps[q].site, l.site) && !(p.steps[q].site === l.site && p.steps[q].how === 'line' && this.s.get(l.site).kind === 'for')); q = p.next[q]) n = q;
    return l.stop = n;
  }
  roundOf(l, n) { let lo = 0, hi = l.rounds.length; while (lo < hi) { const m = (lo + hi) >> 1; if (l.rounds[m] <= n) lo = m + 1; else hi = m; } return n >= l.last && l.last >= 0 ? l.rounds.length : lo - 1; }
  argsOf(c) { return c.args.filter(a => !(a.name === this.lang.self || a.name === 'cls')).map(a => ({ name: a.name, ...this.d.value(this.p.raw(a.val), c.first >= 0 ? this.p.endOf(c.first) : a.event, a.name, 40) })).filter(a => !(/^\*/.test(a.name) && /^(\(\)|\{\})$/.test(a.text))); }
  resultOf(c) { return c.back && c.ok ? this.d.value(this.p.raw(c.back.val), c.end >= 0 ? c.end : this.p.n, c.fn, 60) : null; }
  starts(c) { return c.fn === 'lambda' ? 'The small function' : code(c.fn); }                    // at the beginning of a sentence
  nameOfCall(c) { return c.fn === 'lambda' ? 'the small function' : c.fn; }
  whereTo(id) { const c = this.p.calls[id]; return !c ? '' : c.module ? (c.parent < 0 ? 'the main program' : c.fn) : c.fn; }

  // ---------------------------------------------------------------- the note beside a line

  note(n) {
    const out = [], c = this.check(n), s = this.p.steps[n];
    if (s.how === 'enter') for (const a of this.argsOf(this.p.calls[s.call]).slice(0, 4)) out.push({ text: short(`${a.name} = ${a.text}`, 60) });
    for (const w of this.writes(n).slice(0, 3)) out.push({ text: w.raw === 'u' ? `${w.name} is gone` : short(`${w.name} = ${w.now.text}`, 70) });
    if (c && c.site.kind !== 'while') out.push({ text: c.filled && c.filled.length < 60 ? c.filled : '', answer: c.ok });
    if (out.length < 3) for (const x of this.changes(n).slice(0, 2)) { const one = x.keys.length === 1 && !LISTS.has(x.object.kind) && x.object.kind !== 'set', f = one && this.p.fieldAt(x.object, x.keys[0], this.p.endOf(n)); if (x.name || one) out.push({ text: short(one && f && f.val >= 0 ? `${this.placeName(x, x.keys[0])} = ${this.d.text(this.p.raw(f.val), this.p.endOf(n), this.plainKey(x.object, x.keys[0]))}` : `${x.name} = ${this.d.object(x.object, this.p.endOf(n), 50)}`, 70) }); }
    const call = this.p.calls[s.call], st = this.s.get(s.site);
    if (call.back && st && st.name === 'return' && this.p.stepOf[call.back.event] === n) out.push({ text: short('→ ' + this.d.text(this.p.raw(call.back.val), this.p.endOf(n), call.fn), 60) });
    const x = this.throwAt(n);
    if (x) out.push({ text: x.type });
    const p = this.printed(n);
    if (p.out || p.err) out.push({ text: 'prints ' + short(quote((p.out || p.err).replace(/\n$/, '')), 50) });
    return out.filter((q, i) => !q.text || q.answer !== undefined || out.findIndex(z => z.text === q.text) === i);
  }
  throwAt(n) { if (!this.throwsAt) { this.throwsAt = new Map(); for (const x of this.p.throws.values()) this.throwsAt.set(x.step, x); } return this.throwsAt.get(n) || null; }

  // ---------------------------------------------------------------- the sentence

  tell(n) {
    const { p, d, card } = this, s = p.steps[n], call = p.calls[s.call], site = this.s.get(s.site), out = [], say = (...x) => { if (out.length) out.push(' '); out.push(...x); };
    const x = this.throwAt(n), stops = card.stopped && card.stopped.step === n && card.status !== 'ok';
    if (s.how === 'back') this.tellBack(s, say);
    if (s.how === 'enter') {
      const args = this.argsOf(call), m = call.fn !== 'lambda' && call.args[0] && call.args[0].name === this.lang.self ? d.objectOf(p.raw(call.args[0].val)) : null, made = m && this.lang.maker.test(call.fn);
      say(this.starts(call), ' starts', ...(args.length ? [' with ', ...joined(args.slice(0, 5).map(a => code(short(`${a.name} = ${a.text}`, 60))))] : []), '.', ...(made ? [` It fills a new ${m.type}.`] : []));
      if (site.lambda_ && call.back && p.stepOf[call.back.event] === n) say('It gives back ', code(this.resultOf(call) ? this.resultOf(call).text : '?'), '.');
    }
    if (s.how === 'caught') { const y = p.throws.get(s.caught); if (y) say('The exception ', code(y.type), ' is caught here', ...(y.text ? [': ', code(short(y.text, 110))] : []), '.'); }
    const loop = s.loop >= 0 ? p.loops[s.loop] : null, c = this.check(n), writes = this.writes(n), sets = writes.filter(w => w.site.each), rest = writes.filter(w => !w.site.each);
    if (loop && site.kind === 'for') {
      const total = loop.ended && loop.rounds.length && !loop.late ? ` of ${loop.rounds.length}` : '';
      if (s.how === 'line' && s.round === 0) { const v = this.s.get(site.value), t = this.through(site, n); say('The loop goes through ', ...(t.length && v.kind === 'build' ? t.slice(1) : [code(short(this.s.text(v), 50)), ...t]), '.'); }
      if (s.round !== undefined) say(loop.late ? 'The next round begins' : `Round ${s.round + 1}${total} begins`, ...(sets.length ? [': ', ...joined(sets.slice(0, 4).map(w => code(short(`${w.name} = ${w.now.text}`, 70))))] : []), '.');
      if (loop.last === n) say(loop.late ? 'Nothing is left. The loop is finished.' : loop.rounds.length ? `Nothing is left. The loop is finished after ${loop.rounds.length} ${loop.rounds.length === 1 ? 'round' : 'rounds'}.` : 'There is nothing to go through, so the loop does not run.');
    }
    const tellWrites = () => { for (const w of rest.splice(0, 5)) this.tellWrite(w, n, say); };
    if (site.kind === 'while' && site.name === 'for') tellWrites();       // for (let i = 0; i < 3; i++): i gets its value before the question
    const fits = this.fits(n);
    if (fits) say(...fits);
    if (c && c.plain) { if (c.ok) say(loop && loop.late ? 'The next round begins.' : `Round ${(s.round || 0) + 1}${loop && loop.ended ? ` of ${loop.rounds.length}` : ''} begins.`); } else if (c) {
      const yes = c.ok ? ['yes', 'yes'] : ['no', 'no'];
      if (c.site.kind === 'line') { if (!c.ok) say(code(short(c.text, 70)), ' is not true', ...(c.filled ? [': ', code(short(c.filled, 70))] : []), '.'); else say(code(short(c.text, 70)), ' is true, so it goes on.'); } else {
        say('Is ', code(short(c.text, 80)), ' true? ', ...(c.filled ? [code(short(c.filled, 80)), ': '] : []), yes);
        if (c.site.kind === 'while') { const l = loop, k = l ? l.rounds.length : 0; if (l && l.late) out.push(c.ok ? ', the next round begins.' : '. The loop is finished.'); else if (c.ok) out.push(`, round ${(s.round || 0) + 1}${l && l.ended ? ` of ${k}` : ''} begins.`); else out.push(k ? `. The loop is finished after ${k} ${k === 1 ? 'round' : 'rounds'}.` : ', so the loop does not run.'); } else out.push('.');
      }
    }
    tellWrites();
    if (rest.length) say(`${rest.length} more ${rest.length === 1 ? 'variable is' : 'variables are'} set.`);
    const changes = this.changes(n);
    const silent = y => y.object.kind === 'error' && y.cause < 0 && y.keys.every(k => this.t.words[k] === 'message');       // the text of an exception: super(text) kept it, and the next sentence says it anyway
    for (const y of changes.filter(q => !silent(q)).slice(0, 3)) say(...this.changeWords(y, n));
    if (changes.length > 3) say(`${changes.length - 3} more things change.`);
    const pr = this.printed(n);
    if (pr.out) say('It prints ', code(short(quote(pr.out.replace(/\n$/, '')), 120)), '.');
    if (pr.err && !stops) say('It prints as an error: ', code(short(quote(pr.err.replace(/\n$/, '')), 120)), '.');
    const next = p.steps[n + 1], kid = next && next.how === 'enter' && p.calls[next.call].by === n ? p.calls[next.call] : null;
    const tellKid = () => { const up = kid.via >= 0 ? this.s.get(this.t.a[kid.via]) : null, args = this.argsOf(kid), lib = up && !kid.own_; say(...(lib ? [code(up.name), ' calls ', code(this.nameOfCall(kid))] : kid.parent === s.call ? ['It calls ', code(this.nameOfCall(kid))] : ['Then ', code(this.nameOfCall(kid)), ' runs']), ...(args.length ? [' with ', ...joined(args.slice(0, 5).map(a => code(short(`${a.name} = ${a.text}`, 60))))] : []), '.'); }
    if (kid && kid.parent === s.call) tellKid();
    if (next && next.how === 'back' && next.slept && p.next[n] !== n + 1 && call.id === p.steps[n].call && call.gave !== undefined && p.stepOf[p.endOf(n)] === n && this.t.op[p.endOf(n)] === OP.y) say(this.starts(call), ' gives ', code(d.text(this.t.valueAt(p.endOf(n)), p.endOf(n), '', 60)), ' and waits until somebody asks for the next one.');
    if (x) {
      const words = this.lang.explain ? this.lang.explain(x) : x.text, here = x.type + (words ? ': ' : '');
      if (stops) say(['bad', p.steps.length > n + 1 ? 'Nobody catches this, so the program will end: ' : 'The program stops here: '], code(here + short(words || '', 160)), '.');
      else say('The exception ', code(x.type), ' is thrown', ...(x.text ? [': ', code(short(x.text, 110))] : []), '.', ...(x.caught >= 0 ? [` It is caught in line ${p.steps[x.caught].line}.`] : []));
    } else if (stops) say(['bad', /^(never_ends|not_finished)$/.test(card.status) ? 'Here I stopped the program: ' : card.status === 'wrong_output' ? 'Here the output is wrong: ' : 'The program stops here: '], card.why, '.');
    if (call.last === n && call.end >= 0 && !x && s.how !== 'enter') {
      const v = this.resultOf(call), to = this.whereTo(call.from >= 0 ? call.from : call.parent), left = call.end <= p.endOf(n), alone = call.woke && call.from < 0;
      if (left && call.ok && !call.module) say(this.starts(call), ...(call.yields ? [' is finished.'] : v ? [' gives back ', code(short(v.text, 100)), ...(alone ? ['. Who waits for it can go on now.'] : to ? [', and we go back to ', code(to), '.'] : ['.'])] : alone ? [' is finished.'] : [' ends', ...(to ? [', and we go back to ', code(to)] : []), '.']));
      else if (left && !call.ok) say(this.starts(call), ' is left, because nobody catches the exception here.');
    }
    if (kid && kid.parent !== s.call) tellKid();             // this call ended, and the one that waited goes on with the next call
    if (!out.length) say(...this.otherwise(site, s, call));
    return out.flat(0).reduce((a, q) => { const l = a[a.length - 1]; if (typeof q === 'string' && typeof l === 'string') a[a.length - 1] = l + q; else a.push(q); return a; }, []);
  }
  tellWrite(w, n, say) {
    const { p, d } = this, s = p.steps[n], y = d.objectOf(w.raw), sum = this.sum(w, n);
    if (w.raw === 'u') say(code(w.name), ' is gone now.');
    else if (w.site.empty) say(code(w.name), ' is made. It has no value yet.');
    else if (y && y.kind === 'object' && y.type === 'Object') say(code(w.name), ' is now ', code(w.now.text), '.');
    else if (y && y.kind === 'object') say(code(w.name), ...(y.born >= p.steps[n].event || (s.back >= 0 && this.lang.maker.test(p.calls[s.back].fn)) ? [' is a new ', code(y.type)] : [' is now the ', code(w.now.text)]), '.');
    else if (w.old && w.oldRaw !== 'U' && w.oldRaw !== w.raw && !this.isBig(w.oldRaw) && !y) say(code(w.name), ' changes from ', code(short(w.old.text, 60)), ' to ', ...(sum ? [code(sum), ' = '] : []), code(w.now.text), '.');
    else say(code(w.name), w.oldRaw === w.raw && !y ? ' stays ' : ' is now ', ...(sum ? [code(sum), ' = '] : []), code(w.now.text), '.');
  }
  /** switch (day): which case is it? */
  fits(n) {
    let out = null;
    this.events(n, (e, o) => {
      const s = o === OP.t ? this.s.get(this.t.a[e]) : null, up = s && s.kind === 'branch' && s.name === 'case' ? this.s.get(s.up) : null;
      if (!up || !(up.kind === 'match' || up.kind === 'choice')) return;
      const word = q => { const t = this.s.text(q), m = /^case\s+((?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^"':-]|-(?!>))+?)\s*(?::|->)/.exec(/^(case|default)\b/.test(t) ? t : this.s.line(q)); return m ? m[1] : ''; };
      const all = up.kids.map(k => this.s.get(k)).filter(q => q.kind === 'branch'), names = [word(s)];
      for (let i = all.indexOf(s) - 1; i >= 0 && all[i].empty; i--) names.unshift(word(all[i]));        // case 1: case 2: they belong together
      out = names.includes('') ? ['No case fits, so it takes ', code('default'), '.'] : ['It is the case ', code(short(names.join(', '), 60)), '.'];
    });
    return out;
  }
  tellBack(s, say) {
    const { p, d } = this, b = s.back >= 0 ? p.calls[s.back] : null;
    if (s.waits >= 0) { const c = p.calls[s.call]; say(this.starts(p.calls[s.waits]), ' waits now (', code('await'), '), so ', code(c.module && c.parent < 0 ? 'the main program' : this.nameOfCall(c)), ' goes on.'); return; }
    if (s.woke) { say(this.starts(p.calls[s.call]), ' wakes up and goes on.'); return; }
    if (!b) return;
    if (s.slept) { const e = this.lastYield(b, s.event); say(code(b.fn), ' gave ', code(e >= 0 ? d.text(this.t.valueAt(e), e, '', 60) : '?'), '.'); return; }
    const by = b.via >= 0 ? this.s.get(this.t.a[b.via]) : null, inner = this.lang.maker.test(b.fn) && by && by.above || this.lang.maker.test(b.fn) && b.args[0] && p.calls[s.call].args.some(a => a.name === this.lang.self && p.raw(a.val) === p.raw(b.args[0].val));        // super(name): the same object goes on
    if (this.lang.maker.test(b.fn) && !inner && b.ok) { say('The new ', code(b.fn.replace(this.lang.maker, '') || 'object'), ' is ready.'); return; }
    if (b.module) { say(code(b.fn), ' is loaded.'); return; }
    if (!b.ok) return;
    const v = this.resultOf(b);
    if (v && !(b.yields)) say(this.starts(b), ' gave back ', code(short(v.text, 100)), '.'); else say(this.starts(b), ' is finished.');
  }
  lastYield(c, before) { for (let e = before - 1; e >= 0 && e > before - 40; e--) if (this.t.op[e] === OP.y) return e; return -1; }
  // "total + 3 * 2" with its values, if that says more than the result
  sum(w, n) {
    const s = w.site.from ? this.s.get(w.site.from) : null;
    if (!s || !(s.kind === 'math' || s.kind === 'compare' || s.kind === 'and' || s.kind === 'or')) return null;
    if (s.augment) { const a = this.r.valueOf(s.parts[0], w.event, this.p.steps[n].call), one = /^(\+\+|--)$/.test(this.s.text(this.s.get(s.parts[1]))), f = one ? { text: '1' } : this.fill(s.parts[1], n, w.event); return a && f && !this.isBig(a) && f.text.length < 40 ? `${this.d.text(a, w.event, w.name, 30)} ${s.name} ${this.s.get(s.parts[1]).kind === 'math' ? `(${f.text})` : f.text}` : null; }
    const f = this.fill(s.id, n, w.event);
    return f && f.any && f.text.length <= 60 && f.text !== w.now.text ? f.text : null;
  }
  through(site, n) { const raw = this.r.valueOf(site.value, this.p.endOf(n) + 1, this.p.steps[n].call), x = raw && this.d.objectOf(raw), k = this.s.get(site.value); if (!raw || (x && x.kind === 'other') || raw[0] === 'r') return []; const t = this.d.text(raw, this.p.endOf(n), '', 70); return t === this.s.text(k) ? [] : [': ', code(t)]; }
  otherwise(site, s, call) {
    if (!site) return ['The program goes on here.'];
    if (s.how === 'back' && s.back < 0) return call.yields || this.s.get(call.site).sleeps ? [code(call.fn), ' wakes up and goes on.'] : ['It goes on here.'];
    switch (site.kind === 'line' ? site.name : site.kind) {
      case 'raise': return ['Here an exception is thrown on purpose.'];
      case 'with': return ['It opens ', code(short(this.s.line(site).replace(/^(async )?with |:$/g, ''), 70)), '.'];
      case 'expr': return ['It does ', code(short(this.s.text(this.s.get(site.value)), 80)), '.'];
      case 'match': return ['It compares ', code(short(this.s.text(this.s.get(site.value)), 60)), ' with the cases.'];
      case 'for': return ['The loop begins.'];
      case 'break': { let q = this.s.get(site.up); while (q && !['for', 'while', 'match', 'function'].includes(q.kind)) q = this.s.get(q.up); return q && q.kind === 'match' && !/^break\s+\w/.test(this.s.text(site)) ? ['It leaves the ', code('switch'), '.'] : ['It leaves the loop.']; }
      case 'continue': return ['It goes on with the next round.'];
      case 'assign': { const v = site.value && this.s.get(site.value), w = v && v.kind === 'function' ? this.s.list.find(q => q && q.set && q.from === v.id && q.kind === 'name') : null; if (w) return [code(w.name), ' is now a small function. It does not run yet.']; }       // falls through
      default: return ['It does ', code(short(this.s.text(site).replace(/;$/, ''), 80)), '.'];
    }
  }
}

module.exports = { Story };
