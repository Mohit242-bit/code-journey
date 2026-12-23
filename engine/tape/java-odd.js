'use strict';
// Things in Java that surprise people: ==, whole numbers, numbers that are too big, equals(), toString(), static, streams.
// Every rule only speaks if it really happened in this run.
const { OP } = require('./read');
const { AN, nearName } = require('./helpers');
const { star, better, placeOf, sameWords } = require('./often');

const BIG = /^(String|Integer|Long|Double|Character|Short|Byte|Float|Object)$/;
const CHOOSES = /^(poll\w*|peek\w*|pop|max|min|first|last|getFirst|getLast|removeFirst|removeLast|remove|next|findFirst|findAny|get|orElseThrow|element)$/;
const STREAM = /^(stream|parallelStream|filter|map\w*|boxed|sorted|distinct|limit|skip|flatMap\w*|peek|takeWhile|dropWhile|collect|toList|toArray|max|min|findFirst|findAny|reduce|sum|average|count|of|chars|lines)$/;
const OBJECT_HAS = ['toString', 'equals', 'hashCode', 'compareTo'];

const isArray = x => /\[\]$/.test(x.type);
const classSite = (s, type) => s.list.find(q => q && q.kind === 'class' && q.name === type);
const has = (r, type, name) => r.s.list.some(q => q && (q.kind === 'function' && q.name === `${type}.${name}` || q.kind === 'class' && q.name === type && q.record));
/** The class has no equals() of its own: which line says that? */
function withoutEquals(r, type, before) {
  const s = r.s, own = s.list.find(q => q && q.kind === 'function' && q.name === `${type}.equals`), at = own || classSite(s, type);
  return { why: before, more: `${own ? `equals() of ${type} takes ${AN((/equals\s*\(\s*(?:final\s+)?(\w+)/.exec(s.text(own)) || [])[1] || type)} and not an Object, so nobody calls it` : `The class ${type} has no equals() of its own, so two objects with the same content are not equal`}`, line: at };
}
/** A real equals(Object o). equals(Point p) is another function */
const equalsOf = (r, type) => { const f = r.s.list.find(q => q && q.kind === 'function' && q.name === `${type}.equals`); return f ? /equals\s*\(\s*(?:final\s+)?(?:java\.lang\.)?Object\b/.test(r.s.text(f)) : has(r, type, 'equals'); };

// ---------------------------------------------------------------- one part of a line

/** if (name == "tea"): == asks if both are the same object, not if the text is the same */
function oddCheck(r, test, e, call) {
  const s = r.s.get(test);
  if (!s || e === undefined) return null;
  if (s.kind === 'walrus') { const v = r.s.get(s.parts[0]); return v && v.kind === 'const' ? 'one = gives a value. It does not compare. Two values are compared with ==' : null; }
  if (['and', 'or', 'not'].includes(s.kind)) { for (const k of s.parts) { const found = oddCheck(r, k, e, call); if (found) return found; } return null; }
  if (s.kind !== 'compare' || !/^[!=]=$/.test(s.name) || !s.types || !s.types.every(t => BIG.test(t))) return null;
  const [a, b] = s.parts.map(k => r.valueOf(k, e, call)), said = r.valueOf(s.id, e + 1, call);
  return a && a === b && a !== 'n' && said === (s.name === '==' ? 'F' : 'T') ? `both are ${r.d.text(a, e)}, but ${s.name} only asks if they are the same object in memory. equals() compares what is inside` : null;
}

/** 7 / 2 is 3. 2000000000 * 2 is smaller than 0. (int) 3.9 is 3. Gives { why }, or null */
function odd(r, s, raw, at, call) {
  if (s.kind === 'compare') { const why = oddCheck(r, s.id, at, call); return why ? { why } : null; }
  if (s.kind !== 'math' || !/^i/.test(raw) || !s.parts) return null;
  const all = s.parts.map(k => r.valueOf(k, at, call)), now = raw.slice(1);
  if (s.name === 'cast') {
    const v = all[0] || '';
    if (v[0] === 'f' && String(Number(v.slice(1))) !== now) return { why: `(${s.to}) makes a whole number: from ${v.slice(1)} only ${now} is left` };
    return v[0] === 'i' && v !== raw ? { why: `${v.slice(1)} is too big for ${AN(s.to)}, so it became ${now}` } : null;
  }
  if (all.length !== 2 || !all.every(v => v)) return null;
  if (s.name === '+' && all.some(v => /^r"'/.test(v)) && (s.types || []).includes('char')) return { why: `a letter is also a number for Java, so ${all.map(v => r.d.text(v, at)).join(' + ')} is the number ${now}`, char: true };
  if (!all.every(v => /^i/.test(v))) return null;
  const [a, b] = all.map(v => BigInt(v.slice(1))), long = (s.types || []).includes('long'), exact = s.name === '+' ? a + b : s.name === '-' ? a - b : s.name === '*' ? a * b : null;
  if (s.name === '/' && b !== 0n && a % b !== 0n) return { why: `both numbers are whole, so ${a} / ${b} is ${now}. The part after the point is thrown away` };
  return exact !== null && String(exact) !== now ? { why: `${a} ${s.name} ${b} is ${exact}. That is too big for ${long ? 'a long' : 'an int'}, so it became ${now}`, big: long ? 'long' : 'int' } : null;
}

/** contains(), indexOf(), remove(), get(): they ask equals(), and the class has none. a.equals(b) with two different kinds */
function gave(r, s, raw, c, call, at) {
  const { d } = r, e = at >= 0 ? at : c, of = s.method ? r.valueOf(s.of, e, call) : null, list = d.objectOf(of || 'u'), first = s.args[0] && s.args[0][1], v = first && r.valueOf(first, e, call), x = d.objectOf(v || 'u');
  const same = (y, z) => y && z && y !== z && y.type === z.type && d.object(y, e, 200) === d.object(z, e, 200);
  if (/^(contains|containsKey|containsValue|indexOf|remove|get)$/.test(s.name) && /^(F|n|i-1)$/.test(raw) && list && x && x.kind === 'object' && !equalsOf(r, x.type)) {
    if (d.fields(list, e, 300).some(f => same(d.objectOf(r.t.words[f.key]), x) || same(d.objectOf(r.p.raw(f.val)), x))) return withoutEquals(r, x.type, `${s.name}() found nothing`);
  }
  if (s.name === 'equals' && raw === 'F' && of && v) {
    const [a, b] = [of, v].map(q => java.kindOf(q, d.objectOf(q)));
    if (a !== b && v !== 'n') return { why: `equals() compares ${a} with ${b}. That is never true` };
    if (list && list.kind === 'object' && same(list, x) && !equalsOf(r, x.type)) return withoutEquals(r, x.type, 'equals() said no');
    if (list && x && isArray(list) && same(list, x)) return { why: 'equals() of an array only asks if it is the same array. Arrays.equals(a, b) compares what is inside' };
  }
  return null;
}

/** shop.name() of a record: this is only a field. But if a queue chose the object, then the choice is the interesting thing. Gives { object, key } or { site } */
function getter(r, s, raw, at, call) {
  if (!s.method || (s.args || []).length) return null;
  if (/^(name|toString)$/.test(s.name) && raw[0] === 's') { const v = r.valueOf(s.of, at, call), y = r.d.objectOf(v || 'u'); if (v === 'r' + raw.slice(1) || (y && y.kind === 'enum')) return { through: s.of }; }      // State.OPEN.name()
  const o = r.d.objectOf(r.valueOf(s.of, at, call) || 'u'), f = o && o.kind === 'object' ? r.d.field(o, s.name, at) : null, of = r.s.get(s.of);
  if (!f || r.p.raw(f.val) !== raw) return null;
  return of.kind === 'call' && of.method && CHOOSES.test(of.name) ? { site: of.id } : { object: o.id, key: f.key, e: at };
}

/** new Player[3]: nobody put something into this place */
function cells(name, raw, type) {
  return raw === 'n' ? `the new array only has empty places (null), and nobody put something into ${name}` : /^(i0|f0\.0|F)$/.test(raw) ? `in a new array everything is ${raw === 'F' ? 'false' : raw === 'i0' ? '0' : '0.0'}, and nobody changed ${name}` : `${name} is made here with the ${type}`;
}

/** "" + shop: an object without toString() */
const inText = (name, x) => (x.kind === 'object' ? `${name} is an object without a toString() of its own. Inside a text it only becomes something like ${x.type}@1b6d3586` : isArray(x) ? `${name} is an array. Inside a text it only becomes something like [I@1b6d3586. Arrays.toString(${name}) shows what is in it` : `${name} is put into a text here`);
/** println(shop) printed Shop@1b6d3586. Gives the stop for the card */
function noText(m, x, name, printed, now) {
  if (!/@[0-9a-f]{3,}/.test(printed) || !(x.kind === 'object' || isArray(x))) return null;
  if (x.kind !== 'object') return { why: `${name} is an array, and println() only shows its kind and a number. Arrays.toString(${name}) shows what is in it`, step: now.n, file: m.card.stopped.file, line: m.card.stopped.line };
  const near = nearMethod(m, x.type, 'toString'), site = near || classSite(m.s, x.type);
  if (!site) return null;
  return near ? { why: `the function here is called ${near.name.split('.').pop()}(), but Java looks for toString(). So it only prints the name of the class and a number`, ...placeOf(m, near, -1) } : { why: `the class ${x.type} has no toString() of its own, so Java only prints the name of the class and a number`, ...placeOf(m, site, -1) };
}
/** tostring() and toString(), Sound() and sound(): a function of the class with almost the same name */
function nearMethod(m, type, name) {
  const all = m.s.list.filter(q => q && q.kind === 'function' && q.class_ === type && !q.maker && q.name.includes('.')), names = all.map(q => q.name.split('.').pop());
  if (names.includes(name)) return null;
  const twin = nearName(name, names.filter(n => !OBJECT_HAS.includes(n)));
  return twin ? all[names.indexOf(twin)] : null;
}

// ---------------------------------------------------------------- streams

/** people.stream().filter(…).map(…).max(…): the steps from left to right, and the thing where it begins */
function chain(s, site) {
  const list = [];
  let q = s.get(site);
  while (q && q.kind === 'call' && q.method && STREAM.test(q.name)) { list.unshift(q); q = s.get(q.of); }
  return { list, base: q };
}
/** Nothing came out of a stream: which filter let nothing through, or was there nothing at the beginning? true: it is on the card now */
function emptyStream(m, site, e, call) {
  const { p, r, s } = m, { list, base } = chain(s, site);
  if (!base || !list.some(q => /stream|lines|chars/i.test(q.name))) return false;
  const x = m.d.objectOf(r.valueOf(base.id, e, call) || 'u'), from = p.lastAt(base.id, e, call, [OP.v, OP.a]);
  if (x && x.kind !== 'other' && !m.d.size(x, e)) { m.whyEmpty(x, e, s.text(base), call); return true; }
  for (const f of list) {
    if (f.name !== 'filter' || !f.args[0]) continue;
    const fn = s.get(f.args[0][1]), calls = fn && fn.kind === 'function' ? p.calls.filter(c => c.site === fn.id && c.at > from && c.at <= e && c.back) : [];
    if (fn && fn.kind === 'function' && (!calls.length || calls.some(c => p.raw(c.back.val) !== 'F'))) continue;
    const no = calls.length ? r.noMatch(f, e, calls) : { why: '' };
    for (const q of m.stops) q.made = false;
    m.stops.push({ kind: 'setting', made: true, why: no.why ? no.why.replace('found nothing', 'let nothing through') : `filter(${s.text(fn)}) let nothing through`, ...placeOf(m, f, e) });
    if (no.site) m.further.push(...r.ofSite(no.site, no.event + 1, no.call));
    m.further.push(...r.ofSite(base.id, e, call));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- the whole way of the bad value: is there a line that explains more?

/** 13! does not fit into an int: the first time that it was too big, and the line where the variable got its type */
function tooBig(m) {
  const { p, s, r } = m, last = star(m), site = last && last.big ? s.get(last.site) : null;
  if (!site) return;
  const math = site.kind === 'math' ? site : s.get(site.from);
  if (!math || math.kind !== 'math') return;
  for (let e = last.event, k = 0; k < 100000; k++) {
    e = p.lastAt(math.id, e, last.call, [OP.v, OP.a]);
    if (e < 0) break;
    const q = odd(r, math, p.raw(m.t.val[e]), e, last.call);
    if (q && q.big) Object.assign(last, { why: q.why, event: e, step: p.stepOf[e], val: p.raw(m.t.val[e]) });
  }
  let up = math.augment ? s.get(math.parts[0]) : s.get(math.up);
  if (up && up.kind === 'line') up = s.list.find(q => q && q.set && q.from === math.id);
  if (!up) return;
  const c = up.kind === 'name' && up.scope !== 'g' ? p.calls[last.call] : null, first = c && c.vars.get(up.name), made = first ? s.get(first[2]) : s.list.find(q => q && q.field && q.set && q.name === up.name);
  if (!made || made.line === last.line || !new RegExp(`\\b${last.big}\\b`).test(s.line(made))) return;
  better(m, { why: `${up.name} is ${AN(last.big)}: it only has room for numbers up to ${last.big === 'int' ? '2147483647' : '9223372036854775807'}`, ...placeOf(m, made, first ? first[0] : -1) });
}
/** class Dog extends Animal { String Sound() … }: the program calls sound(), and that is the one of Animal */
function otherName(m) {
  for (const q of m.stops) {
    const c = q.name === 'return' && q.call >= 0 ? m.p.calls[q.call] : null, f = c && m.s.get(c.site), self = c && c.args[0] && c.args[0].name === 'this' ? m.d.objectOf(m.p.raw(c.args[0].val)) : null;
    if (!f || !self || self.kind !== 'object' || !f.class_ || self.type === f.class_ || !f.name.includes('.')) continue;
    const name = f.name.split('.').pop(), near = nearMethod(m, self.type, name);
    if (near) return better(m, { why: `${self.type} has ${near.name.split('.').pop()}(), but the program calls ${name}(), and that is the one of ${f.class_}. Two different names are two different functions`, ...placeOf(m, near, -1) });
  }
  return false;
}
/** static int n: there is only one n for all objects, and more than one object changed it */
function oneForAll(m) {
  const { p, s } = m, q = star(m), w = q && q.site ? s.get(q.site) : null;
  if (!w || w.kind !== 'name' || w.home === undefined || !w.set) return false;
  const home = p.calls[p.modules.get(w.home)], all = (home && home.vars.get(w.name)) || [], who = new Set();
  for (let i = 0; i < all.length; i += 3) { const c = p.calls[p.callAt(all[i])], f = c && s.get(c.site); if (!f || f.maker || !c.args[0] || c.args[0].name !== 'this') continue; who.add(p.raw(c.args[0].val)); }
  const type = s.functionOf(w.id).class_, made = all.length ? s.get(all[2]) : null;
  if (who.size < 2 || !type || !made) return false;
  return better(m, { why: `${w.name.split('.').pop()} is static: there is only one for all objects of the class ${type}, and ${who.size} objects changed it`, ...placeOf(m, made, -1) });
}
/** The queue, the sorted map or sort() put this one first: who decided that? */
function order(m) {
  const { p, s, r } = m;
  for (const q of m.stops) {
    const at = q.site ? s.get(q.site) : null, by = at && at.kind !== 'call' && at.from ? s.get(at.from) : at;
    if (!by || by.kind !== 'call') continue;
    if (q.kind === 'moved' && /^(sort|sorted)$/.test(by.name)) {
      const f = (p.vias.get(p.lastAt(by.id, q.event + 1, q.call, [OP.c])) || []).map(id => s.get(p.calls[id].site))[0];
      return better(m, f && f.line !== by.line ? { why: `${by.name}() asks this function which one comes first`, ...placeOf(m, f, -1) } : { why: `${by.name}() put it at this place`, ...placeOf(m, by, q.event) });
    }
    if (!by.method || !CHOOSES.test(by.name)) continue;
    const x = m.d.objectOf(r.valueOf(by.of, q.event + 1, q.call) || 'u');
    if (!x || !/^(PriorityQueue|PriorityBlockingQueue|TreeSet|TreeMap)$/.test(x.type)) continue;
    const b = r.bornIn(x), how = b.site && b.site.kind === 'call' && b.site.args[0] ? b.site : null, y = m.d.fields(x, q.event, 5).map(f => m.d.objectOf(m.p.raw(f.val)) || m.d.objectOf(m.t.words[f.key])).find(Boolean), own = y && s.list.find(f => f && f.kind === 'function' && f.name === `${y.type}.compareTo`);
    if (how || own) return better(m, { why: `this decides which one comes first in the ${x.type}`, ...placeOf(m, how || own, how ? b.event : -1) });
  }
  return false;
}
/** Shop(int start) { int money = start; }   This makes a new variable. The field money stays 0 */
function twinOfField(m) {
  const { s, p } = m;
  for (const q of m.stops) {
    const at = q.site ? s.get(q.site) : null, by = at && at.augment ? s.get(at.parts[0]) : at;
    if (!by || by.kind !== 'attr') continue;
    const home = s.functionOf(by.id).class_ || (s.get(by.up) || {}).name, locals = s.list.filter(y => y && y.kind === 'name' && y.set && y.scope === 'l' && y.name === by.name && y.from && s.functionOf(y.id).class_ === home);
    for (const y of locals) {
      const f = s.functionOf(y.id), read = s.list.some(z => z && z.kind === 'name' && !z.set && z.name === y.name && z.scope !== 'g' && s.functionOf(z.id) === f && z.id > y.id), e = p.lastAt(y.id, 1e15, -1, [OP.w]);
      if (read || e < 0 || (f.params || []).includes(y.name) || !s.list.some(z => z && z.field && z.name === y.name)) continue;
      return better(m, { why: `this line makes a new variable ${y.name}, and nobody uses it. The field ${y.name} of the object does not change`, ...placeOf(m, y, e) });
    }
  }
  return false;
}
/** A set or a map asks hashCode() first, and then equals() */
function twoInSet(m) {
  const { p, d, r } = m;
  let left = 3000;
  for (const x of p.objects.values()) {
    if (!/^(HashSet|HashMap|LinkedHashSet|LinkedHashMap)$/.test(x.type) || --left < 0) continue;
    const e = p.n, seen = new Map();
    for (const f of d.fields(x, e, 200)) {
      const y = d.objectOf(m.t.words[f.key]);
      if (!y || y.kind !== 'object') continue;
      const text = y.type + d.object(y, e, 300);
      if (!seen.has(text)) { seen.set(text, y); continue; }
      const no = equalsOf(r, y.type), hash = has(r, y.type, 'hashCode');
      if (no && hash) continue;
      const at = m.s.list.find(q => q && q.kind === 'function' && q.name === `${y.type}.equals`) || classSite(m.s, y.type);
      if (at) return better(m, { why: `the ${x.type} holds two objects of the class ${y.type} with the same content. ${no ? 'The class has equals(), but no hashCode(). A set and a map need both' : 'The class has no equals() and hashCode() of its own, so they are not equal'}`, ...placeOf(m, at, -1) });
    }
  }
  return false;
}
/** new Thread(…), and nobody calls start() */
function neverStarted(m) {
  const { p, t, s } = m, started = new Set();
  const made = [...p.objects.values()].filter(x => x.type === 'Thread');
  if (!made.length || made.length > 2000) return false;
  for (let e = 0; e < p.n; e++) if (t.op[e] === OP.c && s.get(t.a[e]).name === 'start') started.add(t.valueAt(e));
  const x = made.find(y => !started.has('o' + y.id)), b = x ? m.r.bornIn(x) : null;
  if (!b || !b.site || b.site.kind !== 'call' || !b.site.new) return false;
  const run = s.list.find(q => q && q.kind === 'call' && q.name === 'start' && q.method);
  m.stops.push({ kind: 'setting', made: false, why: 'this thread was made, but nobody started it', ...placeOf(m, b.site, b.event) });
  return better(m, run ? { why: `start() did not run for ${started.size ? 'every thread' : 'this thread'}`, ...placeOf(m, run, -1) } : { why: 'this thread was made, but nobody calls start(). run() is only a normal function', ...placeOf(m, b.site, b.event) });
}
/** All words are right, but in another order, and they come out of a HashMap: it has no order */
function noOrder(m) {
  const { p, s, r } = m;
  if (!sameWords(m)) return false;
  for (const l of [...p.loops].reverse()) {
    const v = l.rounds.length > 1 && s.get(l.site).kind === 'for' ? s.get(s.get(l.site).value) : null, of = v && v.kind === 'call' && /^(entrySet|keySet|values)$/.test(v.name) ? v.of : v && v.id, x = of && m.d.objectOf(r.valueOf(of, p.steps[l.rounds[1]].event, l.call) || 'u');
    if (x && /^(HashMap|HashSet)$/.test(x.type)) return hashed(m, x);
  }
  const x = [...p.objects.values()].find(y => /^(HashMap|HashSet)$/.test(y.type) && m.d.size(y, p.n) > 1 && m.card.bad.some(b => b.value && b.value === m.d.text('o' + y.id, p.n, '', 80)));
  return x ? hashed(m, x) : false;
}
function hashed(m, x) { const b = m.r.bornIn(x); return b.site ? better(m, { why: `all words are right, only their order is wrong. A ${x.type} has no order. A ${x.type.replace('Hash', 'LinkedHash')} keeps the order, a ${x.type.replace('Hash', 'Tree')} sorts`, ...placeOf(m, b.site, b.event) }) : false; }

function after(m) {
  tooBig(m);
  if (m.card.status !== 'wrong_output') { twinOfField(m); return; }
  const best = star(m);
  if (twinOfField(m) || twoInSet(m) || (best && best.kind === 'setting')) return;
  for (const rule of [oneForAll, otherName, neverStarted, noOrder, order]) if (rule(m)) return;
}

let java = null;
module.exports = language => { java = language; return { oddCheck, odd, gave, getter, cells, inText, noText, emptyStream, after }; };
