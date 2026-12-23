'use strict';
// The words of Java: how values are written, and what its error messages mean.
const { STATEMENTS, OP } = require('./read');
const { AN, count, nearName, noKey } = require('./helpers');
const quote = t => `"${t}"`;

const NAMES = { list: 'list', dict: 'map', set: 'set', deque: 'queue' };
const THINGS = { Stream: 'a stream', IntStream: 'a stream', Scanner: 'a Scanner', Iterator: 'an iterator', Random: 'a Random', PrintStream: 'the output', Thread: 'a thread', Object: 'an object' };
const isArray = x => /\[\]$/.test(x.type);

const java = {
  id: 'java', title: type => type, name: 'Java', none: 'null', nothing: 'null', yes: 'true', no: 'false', self: 'this', maker: /(^|\.)constructor$/,
  float: t => t,
  // Java itself prints lists, sets and maps like this: [1, 2] and {tea=3}
  brackets: kind => (kind === 'dict' ? ['{', '}'] : ['[', ']']),
  empty: kind => (kind === 'dict' ? '{}' : '[]'),
  object: type => [type + ' {', '}'], field: (name, v) => `${name}=${v}`, entry: (k, v) => `${k}=${v}`,
  other: type => THINGS[type] || AN(type),
  klass: type => `class ${type}`,
  typeOf: (raw, x) => (x ? x.type : { i: 'int', f: 'double', s: 'String', S: 'String', T: 'boolean', F: 'boolean', n: 'null', r: /^r"'/.test(raw) ? 'char' : 'value' }[raw[0]] || ''),
  // "a list", "a text", "null"
  kindOf: (raw, x) => (x ? (x.kind === 'list' && isArray(x) ? 'an array' : NAMES[x.kind] ? 'a ' + NAMES[x.kind] : ['StringBuilder', 'StringBuffer'].includes(x.type) ? 'a StringBuilder' : x.kind === 'object' || x.kind === 'error' ? AN(x.type) : java.other(x.type)) : /^r"'/.test(raw) ? 'a letter' : { i: 'a whole number', f: 'a number with a point', s: 'a text', S: 'a text', T: 'true', F: 'false', n: 'null', k: 'a function' }[raw[0]] || 'a value'),
  boxName: (kind, type = '') => (/\[\]$/.test(type) ? 'array' : NAMES[kind] || kind),
  strange: /null|NaN|[\w$.]+@[0-9a-f]{4,}/, prints: /^(println|print|printf|format)$/,
  pieceOf: () => 0,
  isCheck: x => x.type === 'AssertionError', exits: () => false,
  isModule: () => false,
};
module.exports = { java };

// ---------------------------------------------------------------- what an exception means

/** All parts of the line that failed, the ones that belong to the failing part first */
function partsOfLine(m, now) {
  const out = [], go = s => { if (!s || out.includes(s)) return; out.push(s); for (const k of s.kids || []) { const q = m.s.get(k); if (!STATEMENTS.has(q.kind)) go(q); } };
  if (now.site) go(now.site);
  const step = m.p.steps[now.n];
  go(now.site ? m.s.statement(now.site.id) : step && m.s.get(step.site));
  return out;
}
/** Java writes java.lang.Integer. We say Integer */
const bare = t => t.replace(/\b(?:[a-z_]\w*\.)+(?=[A-Z])/g, '').replace(/\$(?=\w)/g, '.');

/** Fills the card for an exception that nobody caught. m: the maker of the card, now: { x: exception, site: the part of the line that failed, e, call } */
java.failure = (m, now) => {
  const { card } = m, { x } = now, t = x.text, line = partsOfLine(m, now), s = now.site;
  const raw = k => (k ? m.raw(k, now) : null), object = k => m.d.objectOf(raw(k) || 'u'), kind = r => java.kindOf(r, m.d.objectOf(r)), name = k => m.text(k), say = q => { card.why = q; };
  const calls = line.filter(q => q.kind === 'call'), h = { raw, object, kind, name, say, line, s, calls };
  let g;
  switch (x.type) {
    case 'NullPointerException': if (isNull(m, now, h)) return; break;
    case 'ArrayIndexOutOfBoundsException': case 'IndexOutOfBoundsException': case 'StringIndexOutOfBoundsException': if (noPlace(m, now, h)) return; break;
    case 'NegativeArraySizeException': { const a = line.find(q => q.sizes), k = a && (a.sizes.find(z => /^i-/.test(raw(z) || '')) || a.sizes[0]); say(`an array cannot have the size ${t}`); if (k) { m.show(k, now); m.follow(k, now); } return; }
    case 'ArithmeticException': {
      if (t === '/ by zero') {
        say('divided by zero');
        const q = line.find(y => y.kind === 'math' && /^[/%]$/.test(y.name) && raw(y.parts[1]) === 'i0'), c = calls.find(y => y.args.length === 2 && raw(y.args[1][1]) === 'i0'), k = q ? q.parts[1] : c ? c.args[1][1] : 0;
        if (k) { m.show(k, now); m.follow(k, now); }
        return;
      }
      if (/Non-terminating decimal/.test(t)) { say('the exact result has no end (like 1 / 3 = 0.333…), and BigDecimal does not cut it by itself'); parts(m, now, h); return; }
      break;
    }
    case 'NumberFormatException': {
      const c = calls.find(q => /^(parse|valueOf|decode)/.test(q.name) && q.args[0] && /^[snS]/.test(raw(q.args[0][1]) || '')) || calls.find(q => q.args[0] && /^[snS]/.test(raw(q.args[0][1]) || '')), k = c && c.args[0][1], r = raw(k);
      if (!c) break;
      const v = r[0] === 'n' ? '' : m.d.parse(r).plain, whole = /^(parseInt|parseLong|valueOf|parseShort|parseByte)$/.test(c.name) && !/Double|Float|Decimal/.test(c.on || '');
      say(r === 'n' ? `${c.name}() got null, and not a text with a number` : `${c.name}() got ${m.d.text(r, now.e)}, and that is not ${whole ? 'a whole number' : 'a number'}${!v ? '' : v !== v.trim() && /^-?\d+$/.test(v.trim()) ? '. There are spaces around it' : whole && /^-?\d+\.\d+$/.test(v) ? '. It has a point' : whole && /^-?\d{10,}$/.test(v) ? `. It is too big for ${/Long/.test(c.name + (c.on || '')) ? 'a long' : 'an int'}` : ''}`);
      m.show(k, now); m.follow(k, now);
      if (r === 'n') noKey(m);
      return;
    }
    case 'ClassCastException': {
      if (!(g = /class (\S+) cannot be cast to class (\S+)/.exec(t))) break;
      const [is, want] = [bare(g[1]), bare(g[2])], k = line.find(q => { const r = raw(q.id); return r && java.typeOf(r, m.d.objectOf(r)).replace(/^int$/, 'Integer').replace(/^double$/, 'Double') === is.split('.').pop(); });
      say(`${k ? name(k.id) : 'the value'} is ${AN(is)}, and not ${AN(want)}`);
      if (/^(Integer|Long|Double|Float)$/.test(want) && /^(Integer|Long|Double|Float)$/.test(is)) card.why += '. A cast does not change one kind of number object into another';
      if (/^Comparable$/.test(want)) card.why = `Java does not know how to put objects of the class ${is} in order, because ${is} is not Comparable`;
      if (k) { m.show(k.id, now); m.follow(k.id, now); }
      return;
    }
    case 'NoSuchElementException': case 'InputMismatchException': case 'EmptyStackException': if (nothingLeft(m, now, h)) return; break;
    case 'ConcurrentModificationException': if (changedInside(m, now, h)) return; break;
    case 'UnsupportedOperationException': {
      const c = calls.find(q => q.method && object(q.of));
      if (!c) break;
      const o = object(c.of), b = m.r.bornIn(o), by = b.site && b.site.kind === 'call' ? b.site : null;
      say(`${name(c.of)} cannot be changed${by ? `, because ${by.on ? by.on + '.' : ''}${by.name}() made it` : ''}, so ${c.name}() is not allowed`);
      m.show(c.of, now); m.follow(c.of, now);
      if (by && !m.stops.some(q => q.made && q.line === by.line)) { for (const q of m.stops) q.made = false; m.stops.push({ kind: 'setting', made: true, why: `${by.name}() makes a ${java.boxName(o.kind)} that never changes`, step: m.p.stepOf[b.event], file: m.s.pathOf(by), line: by.line }); }
      return;
    }
    case 'StackOverflowError': { say('a function calls itself and never stops'); const list = m.selfCalls(now.n); if (list) m.stops.push(...list); return; }
    case 'OutOfMemoryError': say('the program needs more memory than Java gives it'); parts(m, now, h); return;
    case 'FileNotFoundException': case 'NoSuchFileException': case 'AccessDeniedException': case 'FileAlreadyExistsException': case 'DirectoryNotEmptyException': {
      const f = t.replace(/ \(.*\)$/, ''), a = calls.flatMap(q => q.args.map(y => y[1])).find(k => { const r = raw(k); return r && (r === 's' + JSON.stringify(f) || r === 'r' + JSON.stringify(f)); });
      say(x.type === 'AccessDeniedException' || /Permission denied/.test(t) ? `the program may not use ${quote(f)}` : /Is a directory/.test(t) ? `${quote(f)} is a folder, not a file` : x.type === 'FileAlreadyExistsException' ? `${quote(f)} is already there` : x.type === 'DirectoryNotEmptyException' ? `the folder ${quote(f)} is not empty` : `there is no file or folder ${quote(f)}`);
      if (a) { m.show(a, now); m.follow(a, now); }
      return;
    }
    case 'ArrayStoreException': say(`this array cannot hold ${AN(bare(t))}`); parts(m, now, h); return;
    case 'NoSuchFieldError': case 'NoSuchMethodError': case 'NoClassDefFoundError': case 'ClassNotFoundException': say(`Java did not find ${bare(t.replace(/\//g, '.'))}. Is its file or library there?`); return;
    default: if (/Format/.test(x.type) && format(m, now, h)) return;
  }
  say(`${x.type}${t ? ': ' + (t.length > 200 ? t.slice(0, 200) + '…' : t) : ''}`);
  parts(m, now, h);
};
/** We know no special meaning: show what the line used, and follow the most suspicious value */
function parts(m, now, { line, raw }) {
  const { site: s } = now;
  if (!s) return;
  const list = m.r.parts({ parts: [...(s.args || []).map(a => a[1]), ...(s.parts || []), ...(s.sizes || []), s.of, s.key, s.value].filter(Boolean), event: now.e, call: now.call }), all = list.length ? list : line.flatMap(q => (['name', 'attr', 'item', 'call'].includes(q.kind) && !q.set && raw(q.id) ? [{ site: q.id, val: raw(q.id) }] : [])), bad = all.find(q => q.val === 'n') || all[0];
  for (const q of all.slice(0, 3)) m.show(q.site, now);
  if (bad) m.follow(bad.site, now);
}

/** static final Shop SHOP = new Shop(): this runs before main(). If it fails, Java itself writes the message */
java.beforeMain = m => (/ExceptionInInitializerError/.test(m.run.stderr) ? [...m.p.throws.values()].filter(x => x.caught < 0).pop() || null : null);

/** All lines are done, but a thread pool still waits for work: where was it made? */
java.alive = m => {
  if (!anyOf(m.run.alive, /^pool /)) return;
  const e = m.t.op.findLastIndex((o, i) => o === OP.c && m.s.get(m.t.a[i]).on === 'Executors'), s = e >= 0 ? m.s.get(m.t.a[e]) : null, closed = m.s.list.find(q => q && q.kind === 'call' && /^(shutdown|shutdownNow|close)$/.test(q.name));
  if (s) { m.stops.push({ kind: 'setting', made: true, why: `this makes the thread pool. ${closed ? `${closed.name}() did not run` : 'No line calls shutdown()'}, so its threads wait for more work for ever`, step: m.p.stepOf[e], file: m.s.pathOf(s), line: s.line }); m.card.stopped = m.spot(m.s.pathOf(s), s.line, m.p.steps.length - 1); }
};
const anyOf = (list, what) => (list || []).some(n => what.test(n));

// ---------------------------------------------------------------- null

function isNull(m, now, h) {
  const { raw, name, say, line, calls } = h, t = now.x.text, { p } = m;
  let g, k = 0, what = '';
  const nothing = q => q && raw(q) === 'n';
  // the last null that this line met
  const last = () => { const from = p.steps[now.n] ? p.steps[now.n].event : 0; for (let e = now.x.event - 1; e >= from; e--) if ((m.t.op[e] === OP.v || m.t.op[e] === OP.a) && p.raw(m.t.val[e]) === 'n' && p.callAt(e) === now.call) return m.t.a[e]; return 0; };
  if ((g = /^Cannot invoke "(?:[^"(]*\.)?(\w+)\(.*?\)"/.exec(t))) {
    const c = calls.find(q => q.method && q.name === g[1] && nothing(q.of));
    if (c) { k = c.of; what = `and null has no .${g[1]}()`; } else { k = last(); what = /^(int|long|double|boolean|char|float|short|byte)Value$/.test(g[1]) ? `and null is not ${g[1] === 'booleanValue' ? 'true or false' : g[1] === 'charValue' ? 'a letter' : 'a number'}` : `and null has no .${g[1]}()`; }
  } else if ((g = /^Cannot (read|assign) field "(\w+)"/.exec(t))) {
    const q = line.find(y => y.kind === 'attr' && y.name === g[2] && nothing(y.of));
    k = q ? q.of : last(); what = g[1] === 'read' ? `and null has no .${g[2]}` : `and nobody can put .${g[2]} into null`;
  } else if (/^Cannot (load from|store to|read the array length)/.test(t)) {
    const q = line.find(y => (y.kind === 'item' || (y.kind === 'attr' && y.name === 'length')) && nothing(y.of));
    k = q ? q.of : last(); what = /length/.test(t) ? 'and null has no .length' : 'and null has no places';
  } else if (/^Cannot (throw|enter)/.test(t)) { k = last(); what = 'and that is not possible with null'; } else {
    const c = calls.find(q => q.args.some(a => nothing(a[1]))) || null;
    if (c) { k = c.args.find(a => nothing(a[1]))[1]; what = `and ${c.name}() does not take null`; if (t && !/^Cannot/.test(t)) what += ': ' + t; } else { k = last(); what = 'and that is not allowed here'; }
  }
  const s = m.s.get(k);
  if (!s) return false;
  if (s.kind === 'const') { say(`null is used here, ${what}`); return true; }
  say(`${name(k)} is null, ${what}`); m.show(k, now); m.follow(k, now); m.notYet(now);
  const first = m.stops[0], from = first && first.site && m.s.get(first.site).from, own = from && m.text(from).startsWith(name(k) + '.');       // node = node.next in a loop: the list came to its end
  if (own) m.loopCheck(now, [k], `this loop goes on, but ${name(k)} is null now`);
  noKey(m);
  tooEarly(m, now, s);
  neverSet(m);
  return true;
}
/** static final Shop SHOP = new Shop(); static final List<String> NAMES = …: the first line already needs NAMES */
function tooEarly(m, now, s) {
  const { p } = m, set = s.scope === 'g' ? m.s.list.find(q => q && q.kind === 'name' && q.set && q.scope === 'g' && q.name === s.name && q.home === s.home) : null;
  if (!set || p.lastAt(set.id, now.e, -1, [OP.w]) >= 0) return;
  let c = p.calls[now.call], by = -1;
  while (c && !m.s.get(c.site).once) { by = c.by; c = p.calls[c.parent]; }
  const step = c ? (by >= 0 ? by : now.n) : -1;
  if (step < 0) return;
  for (const q of m.stops) q.made = false;
  m.stops.push({ kind: 'setting', made: true, why: `this line runs first, and it already needs ${s.name}`, step, file: p.steps[step].file, line: p.steps[step].line }, { kind: 'setting', made: false, why: `${s.name} gets its value only here. Java goes from the top to the bottom`, step: -1, file: m.s.pathOf(set), line: set.line });
}
/** The class has a field, and no line ever gave it a value in this object */
function neverSet(m) {
  const last = m.stops[m.stops.length - 1], s = last && last.made && last.site ? m.s.get(last.site) : null;
  if (!s || !s.field || !s.empty) return;
  const home = m.s.get(s.up), sets = m.s.list.filter(q => q && q.kind === 'attr' && q.set && !q.field && q.name === s.name && (m.s.get(q.of) || {}).name === 'this' && m.s.functionOf(q.id).class_ === home.name);
  last.kind = 'setting'; last.why = `${s.name} gets no value here, so Java puts null into it`;
  const o = m.t.op[last.event] === OP.W ? m.t.valueAt(last.event) : '', ran = y => { for (let e = m.p.n - 1; e >= 0 && o; e--) if (m.t.op[e] === OP.W && m.t.a[e] === y.id && m.t.valueAt(e) === o) return true; return false; };
  if (sets.some(ran)) { if (m.stops.length > 1) { last.made = false; m.stops[0].made = true; } return; }       // a chain of objects: its last one always points to null
  const q = sets.find(y => y.id && m.p.lastAt(y.id, 1e15, -1, [OP.W]) < 0) || sets[0];
  if (q) { last.made = false; m.stops.push({ kind: 'setting', made: true, why: `${s.name} would get its value here, but this line did not run for this object`, step: -1, file: m.s.pathOf(q), line: q.line }); return; }
  // Shop(String name) { name = name; }: the parameter gets its own value, and the field gets nothing
  const twin = m.s.list.find(y => y && y.kind === 'name' && y.set && y.scope === 'l' && y.name === s.name && y.from && m.s.get(y.from).kind === 'name' && m.s.get(y.from).name === s.name && m.s.functionOf(y.id).class_ === home.name);
  if (twin) { last.made = false; m.stops.push({ kind: 'setting', made: true, why: `this line gives the parameter ${s.name} its own value. The field is this.${s.name}`, step: -1, file: m.s.pathOf(twin), line: twin.line }); }
}

// ---------------------------------------------------------------- a place that does not exist

function noPlace(m, now, h) {
  const { raw, object, name, say, line, calls } = h, t = now.x.text;
  const g = /(?:Index|index) (-?\d+)(?: out of bounds for length (\d+)|, (?:size|length):? (\d+))?|index out of range: (-?\d+)/.exec(t), at = g ? g[1] || g[4] : null, size = g ? g[2] || g[3] : null, has = k => 'i' + at === raw(k);
  const item = at !== null && line.find(q => q.kind === 'item' && has(q.key)), c = !item && at !== null ? calls.find(q => q.method && q.args.some(a => has(a[1]))) : null, k = item ? item.key : c ? c.args.find(a => has(a[1]))[1] : 0, of = item ? item.of : c ? c.of : 0;
  if (!k) {
    const b = /begin (-?\d+), end (-?\d+), length (\d+)/.exec(t) || /[Rr]ange \[(-?\d+), (-?\d+)\) out of bounds for length (\d+)/.exec(t), sub = calls.find(q => q.method && /^sub(string|Sequence|List)$/.test(q.name));
    if (b && sub) {
      const odd = +b[1] < 0 ? 0 : 1, a = sub.args[odd] || sub.args[0];
      say(`${sub.name}() was asked for the places ${b[1]} to ${b[2]}, but ${name(sub.of)} has the length ${b[3]}${+b[1] > +b[2] ? '. The beginning is behind the end' : ''}`);
      for (const y of sub.args) m.show(y[1], now); m.show(sub.of, now);
      if (!m.follow(a[1], now) && !sub.args.some(y => m.follow(y[1], now))) m.follow(sub.of, now);
      return true;
    }
    return false;
  }
  const o = object(of), n = size !== null ? +size : m.sizeOf(raw(of)), what = name(of);
  say(n ? `place ${at} does not exist, ${what} has only the places 0 to ${n - 1}` : `${what} is empty, so it has no place ${at}`);
  const main = !n && o ? m.p.calls.find(q => q.parent < 0 && q.fn === 'main') : null;
  if (main && main.args[0] && m.p.raw(main.args[0].val) === 'o' + o.id) { say(`${what} is empty, because the program was started without words behind its name. So it has no place ${at}`); m.show(of, now); m.here(`${what}[${at}] is used here`); return true; }
  m.show(k, now); m.show(of, now);
  m.further.push(...m.r.ofSite(of, now.e, now.call));
  if (!n && o && !isArray(o)) m.whyEmpty(o, now.e, what, now.call); else if (!m.follow(k, now)) m.follow(of, now);
  m.loopCheck(now, [k], `this check let ${name(k)} become ${at}`);
  const b = o ? m.r.bornIn(o) : null;
  if (b && b.site && b.site.sizes) m.further.unshift({ kind: 'setting', made: false, why: `${what} got its ${n} places here`, step: m.p.stepOf[b.event], file: m.s.pathOf(b.site), line: b.site.line });
  return true;
}
function nothingLeft(m, now, h) {
  const { raw, object, kind, name, say, calls } = h, t = now.x.text, c = calls.find(q => q.method && /^(next\w*|get|getAs\w+|orElseThrow|remove\w*|pop|peek|element|first|last|getFirst|getLast|firstKey|lastKey)$/.test(q.name)) || calls.find(q => q.method);
  if (!c) return false;
  const o = object(c.of);
  if (o && o.type === 'Scanner') { say(now.x.type === 'InputMismatchException' ? `${c.name}() wanted ${/Int|Long/.test(c.name) ? 'a whole number' : 'a number'}, but the input has something else${t ? ': ' + t.replace(/^For input string: /, '') : ''}` : `${c.name}() wanted more input, but there is no more`); m.here(`${c.name}() reads here`); return true; }
  if (/^No value present/.test(t)) {
    const long = name(c.of).length > 50;
    say(`${long ? 'the Optional' : name(c.of)} has no value in it, so ${c.name}() has nothing to give`); m.show(c.of, now);
    if (java.emptyStream(m, c.of, now.e, now.call)) return true;
    const n = m.stops.length; m.follow(c.of, now);
    const last = m.stops[m.stops.length - 1], from = m.stops.length > n && last.site ? m.s.get(last.site) : null;      // Optional<Item> best = items.stream()…; … best.get()
    if (from) java.emptyStream(m, from.from || from.id, last.event + 1, last.call);
    return true;
  }
  if (o && o.kind !== 'other' && !m.d.size(o, now.e)) { say(`${name(c.of)} is empty, so ${c.name}() has nothing to give`); m.show(c.of, now); m.whyEmpty(o, now.e, name(c.of), now.call); m.loopCheck(now, [c.of], `this check lets the loop go on, but ${name(c.of)} is empty`); return true; }
  say(`${c.name}() was called, but nothing is left`); m.show(c.of, now); m.follow(c.of, now); m.loopCheck(now, [c.of], 'this check lets the loop go on, but nothing is left');
  void raw; void kind;
  return true;
}
/** for (String s : names) names.remove(s): the list may not change while a loop goes through it */
function changedInside(m, now, { say }) {
  const { p, t } = m, loops = p.loops.filter(l => m.s.get(l.site).kind === 'for' && l.call === now.call && !l.ended && l.rounds.length);
  for (const l of loops.reverse()) {
    const s = m.s.get(l.site), v = m.s.get(s.value), of = v.kind === 'call' && v.method && /^(entrySet|keySet|values)$/.test(v.name) ? v.of : v.id, begin = p.steps[l.rounds[0]].event, x = m.d.objectOf(m.r.valueOf(of, now.e, now.call) || 'u');
    if (!x) continue;
    for (let i = x.sizes.length - 3; i >= 0; i -= 3) {
      if (x.sizes[i] < begin) break;
      const by = x.sizes[i + 2] >= 0 ? m.s.get(t.a[x.sizes[i + 2]]) : null;
      say(`the loop goes through ${m.text(of)}, and at the same time somebody changes it`);
      m.card.stopped = m.spot(m.s.pathOf(s), s.line, now.n);
      m.stops.push({ kind: 'setting', made: true, why: by && by.kind === 'call' ? `${by.name}() changes ${m.text(of)} while the loop still goes through it` : `${m.text(of)} changes here while the loop still goes through it`, step: p.stepOf[x.sizes[i]], file: by ? m.s.pathOf(by) : p.steps[p.stepOf[x.sizes[i]]].file, line: by ? by.line : p.steps[p.stepOf[x.sizes[i]]].line });
      return true;
    }
  }
  return false;
}
/** String.format("%d", "tea") */
function format(m, now, { raw, kind, say, calls, name }) {
  const c = calls.find(q => /^(printf|format|formatted)$/.test(q.name)), x = now.x;
  if (!c) return false;
  const first = c.name === 'formatted' ? raw(c.of) : raw((c.args[0] || [])[1]), text = first && first[0] === 's' ? m.d.parse(first).plain : '', specs = [...text.matchAll(/%(\d+\$)?[-#+ 0,(<]*\d*(?:\.\d+)?([a-zA-Z%])/g)].filter(q => !/[n%]/.test(q[2])), values = c.name === 'formatted' ? c.args : c.args.slice(1);
  if (x.type === 'MissingFormatArgumentException') { say(`the text for ${c.name}() has ${count(specs.length, 'place')} for values (${specs.map(q => q[0]).join(' ')}), but it gets only ${values.length}`); return true; }
  const i = specs.findIndex((q, k) => { const r = values[k] && raw(values[k][1]); return r && (/[dxo]/.test(q[2]) ? !/^[in]/.test(r) : /[feg]/.test(q[2]) ? !/^[fn]/.test(r) : false); });
  if (x.type === 'IllegalFormatConversionException' && i >= 0) { const k = values[i][1]; say(`${specs[i][0]} needs ${/[dxo]/.test(specs[i][2]) ? 'a whole number' : 'a number with a point'}, but ${name(k)} is ${kind(raw(k))}`); m.show(k, now); m.follow(k, now); return true; }
  return false;
}

/** printf("%s: %5.2f%n", a, b): the text that comes out as a pattern with one group for every value */
java.places = (m, s, now) => {
  if (!/^(printf|format|formatted)$/.test(s.name)) return null;
  const all = s.args.map(a => a[1]), isText = q => q && /^[sS]/.test(m.raw(q, now) || '');
  if (s.name !== 'formatted' && !isText(all[0])) all.shift();  // format(Locale.US, "…", x)
  const of = s.name === 'formatted' ? s.of : all.shift(), first = isText(of) ? m.d.parse(m.raw(of, now)).plain : undefined, sites = [], plain = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (first === undefined || all.some(q => { const x = m.d.objectOf(m.raw(q, now) || 'u'); return x && /^Object\[\]$/.test(x.type); })) return null;
  let pattern = '', at = 0, next = 0;
  for (const q of first.matchAll(/%(?:(\d+)\$)?[-#+ 0,(]*\d*(?:\.\d+)?(?:[tT])?([a-zA-Z%])/g)) {
    pattern += plain(first.slice(at, q.index)); at = q.index + q[0].length;
    if (q[2] === 'n') pattern += '\\n'; else if (q[2] === '%') pattern += '%';
    else { const site = all[q[1] ? q[1] - 1 : next++]; if (!site) return null; sites.push(site); pattern += '([^]*?)'; }
  }
  return { of, sites, pattern: pattern + plain(first.slice(at)) + '\\n?$' };
};

Object.assign(java, require('./java-odd')(java));

java.syntax = require('./java-syntax').syntax;

// ---------------------------------------------------------------- how println() writes a list

/** The text of a list or a map as println() writes it, and where every value stands in it: { text, leaves: [{ from, to, text, path: [{ object, key }] }] } */
java.written = (d, raw, e) => {
  const leaves = [];
  let text = '', n = 0;
  const go = (r, path) => {
    if (++n > 3000) throw new Error('too long');
    const v = d.parse(r), from = text.length;
    if (v.kind !== 'object') { text += v.plain !== undefined ? v.plain : /^'.*'$/.test(v.text) ? v.text.slice(1, -1) : v.text; if (path.length) leaves.push({ from, to: text.length, text: v.text, path }); return; }
    const x = d.p.objects.get(v.object);
    if (!x || !NAMES[x.kind]) throw new Error('not a list');
    const all = d.fields(x, e);
    if (all.length !== d.size(x, e)) throw new Error('not complete');
    text += x.kind === 'dict' ? '{' : '[';
    all.forEach((f, i) => {
      if (i) text += ', ';
      const here = [...path, { object: x, key: f.key }];
      if (x.kind === 'dict') { go(d.word(f.key), here); text += '='; }
      go(x.kind === 'set' ? d.word(f.key) : d.p.raw(f.val), here);
    });
    text += x.kind === 'dict' ? '}' : ']';
  };
  try { go(raw, []); } catch { return null; }
  return { text, leaves };
};
