'use strict';
// The words of JavaScript: how values are written, and what its error messages mean.
const path = require('path');
const { STATEMENTS } = require('./read');
const { AN, count, nearName, noKey } = require('./helpers');
const quote = t => `"${t}"`;

const NAMES = { list: 'array', dict: 'Map', set: 'Set' };
const PLAIN = { list: 'Array', dict: 'Map', set: 'Set', object: 'Object' };        // the usual class of each kind. Its name is not shown: {a: 1} and not Object {a: 1}
const before = (kind, type) => (type === PLAIN[kind] ? '' : type + ' ');
const THINGS = { Promise: 'a promise', Generator: 'a generator', AsyncGenerator: 'a generator', Proxy: 'a proxy', global: 'the global object', WeakMap: 'a WeakMap', WeakSet: 'a WeakSet' };

const javascript = {
  id: 'javascript', title: type => type, name: 'JavaScript', none: 'null', nothing: 'undefined', yes: 'true', no: 'false', self: 'this', maker: /(^|\.)constructor$/,
  float: t => t,
  brackets: (kind, type) => (kind === 'dict' ? [`${before(kind, type) || 'Map '}{`, '}'] : kind === 'set' ? [`${before(kind, type) || 'Set '}{`, '}'] : [before(kind, type) + '[', ']']),
  empty: (kind, type) => javascript.brackets(kind, type).join(''),
  object: type => [before('object', type) + '{', '}'], field: (name, v) => `${name}: ${v}`, entry: (k, v) => `${k} => ${v}`,
  other: type => THINGS[type] || (/Iterator$/.test(type) ? 'an iterator' : AN(type)),
  klass: type => `class ${type}`,
  typeOf: (raw, x) => (x ? x.type : { i: 'number', f: 'number', s: 'string', S: 'string', T: 'boolean', F: 'boolean', n: 'null', U: 'undefined', r: 'value' }[raw[0]] || ''),
  // "an array", "a text", "undefined"
  kindOf: (raw, x) => (x ? (NAMES[x.kind] ? AN(NAMES[x.kind]) : x.kind === 'class' ? `the class ${x.type}` : x.kind === 'object' ? (x.type === 'Object' ? 'an object' : AN(x.type)) : x.kind === 'error' ? AN(x.type) : javascript.other(x.type)) : raw === 'fNaN' ? 'NaN (not a number)' : { i: 'a number', f: 'a number', s: 'a text', S: 'a text', T: 'true', F: 'false', n: 'null', U: 'undefined', k: 'a function' }[raw[0]] || 'a value'),
  boxName: kind => NAMES[kind] || kind,
  strange: /\[object\b|undefined|NaN|\[Function/, prints: /^(log|info|debug|write|table|dir)$/,
  oneText: true,                                               // console.log("a", b) writes one text for all its parts
  isCheck: () => false, exits: () => false,
  /** './config' in /shop/main.js is /shop/config.js, or /shop/config/index.js */
  isModule: (file, name, from) => { if (!/^[./]/.test(name)) return false; const f = path.resolve(path.dirname(from), name); return [f, f + '.js', f + '.cjs', f + '.mjs', path.join(f, 'index.js')].includes(file); },
  syntax: message => message.replace(/^SyntaxError: /, ''),
};
module.exports = { javascript };

// ---------------------------------------------------------------- what an exception means

const nothing = r => r === 'n' || r === 'U';
const isTextNumber = t => t.trim() !== '' && !Number.isNaN(Number(t));

/** All parts of the line that failed, the ones that belong to the failing part first */
/** './shopp' and there is only shop.js */
function near(want, names) {
  const bare = n => n.replace(/\.\w+$/, ''), twin = names.find(n => n !== want && bare(n) === bare(want)) || nearName(want, names) || nearName(bare(want), names.map(bare));
  return names.find(n => n === twin || bare(n) === twin) || '';
}
function partsOfLine(m, now) {
  const out = [], go = s => { if (!s || out.includes(s)) return; out.push(s); for (const k of s.kids || []) { const q = m.s.get(k); if (!STATEMENTS.has(q.kind)) go(q); } };
  if (now.site) go(now.site);
  const step = m.p.steps[now.n];
  go(now.site ? m.s.statement(now.site.id) : step && m.s.get(step.site));
  return out;
}

/** Fills the card for an exception that nobody caught. m: the maker of the card, now: { x: exception, site: the part of the line that failed, e, call } */
javascript.failure = (m, now) => {
  const { card } = m, { x } = now, t = x.text, line = partsOfLine(m, now), s = now.site;
  const raw = k => (k ? m.raw(k, now) : null), object = k => m.d.objectOf(raw(k) || 'u'), kind = r => javascript.kindOf(r, m.d.objectOf(r)), name = k => m.text(k), say = q => { card.why = q; };
  const h = { raw, object, kind, name, say, line, s };
  let g;
  if (x.code === 'ERR_ASSERTION') return checked(m, now, h);
  if (x.code && /^E[A-Z]+$/.test(x.code) && outside(m, now, h)) return;
  if (/MODULE_NOT_FOUND$/.test(x.code || '')) {
    g = /Cannot find (?:module|package) '(.+?)'/.exec(t);
    const twin = x.near && x.want ? near(x.want, x.near) : '', spec = x.spec || (g && g[1]);
    say(g ? (/^[./]|^file:/.test(g[1]) ? (x.folder === 0 ? `there is no folder for the file ${quote(spec)}` : `there is no file ${quote(spec)}${twin ? `, but there is ${twin}` : ''}`) : `the package ${g[1]} is not there: it is not installed in this project`) : t.split('\n')[0]);
    m.here('this line needs it');
    return;
  }
  if (x.wants) {                                               // import { totl } from './shop.mjs'
    const gives = x.gives || [], twin = nearName(x.wants, gives.map(q => q[0])), y = gives.find(q => q[0] === twin), f = m.s.files[x.to];
    say(`${x.spec} gives no ${x.wants} to others${twin ? `, but it gives ${twin}` : ''}`);
    if (f && gives.length) m.stops.push({ kind: 'setting', made: false, why: y ? `here ${twin} is given to others` : 'here the file says what it gives to others', step: -1, file: f.path, line: (y || gives[0])[1] });
    m.here(`${x.wants} is asked for here`);
    return;
  }
  switch (x.type) {
    case 'TypeError': if (typeError(m, now, h)) return; break;
    case 'ReferenceError': if (referenceError(m, now, h)) return; break;
    case 'RangeError': {
      if (/call stack/.test(t)) { say('a function calls itself and never stops'); const list = m.selfCalls(now.n); if (list) m.stops.push(...list); return; }
      if (/Invalid (array|typed array|string) length/.test(t)) { const a = argumentWith(line, raw, r => /^[if]/.test(r)); say(`a list or a text can not have ${a ? `the size ${m.d.text(raw(a), now.e)}` : 'this size'}`); if (a) { m.show(a, now); m.follow(a, now); } return; }
      if (/Invalid time value/.test(t) && s && s.method) { say(`${name(s.of)} is not a real date`); m.show(s.of, now); m.follow(s.of, now); return; }
      break;
    }
    case 'SyntaxError': if (json(m, now, h)) return; break;
    default:
  }
  say(`${x.type === 'value' ? 'a value was thrown that is no error' : x.type}${t ? ': ' + (t.length > 200 ? t.slice(0, 200) + '…' : t) : ''}`);
  if (!s) return;
  const list = m.r.parts({ parts: [...(s.args || []).map(a => a[1]), ...(s.parts || []), s.of, s.key, s.value].filter(Boolean), event: now.e, call: now.call }), bad = list.find(q => nothing(q.val) || q.val === 'fNaN') || list[0];
  for (const q of list.slice(0, 3)) m.show(q.site, now);
  if (bad) m.follow(bad.site, now);
};
const argumentWith = (line, raw, ok) => { for (const s of line) for (const a of s.args || []) if (a[1] && raw(a[1]) && ok(raw(a[1]))) return a[1]; return 0; };

// ---------------------------------------------------------------- undefined and null

/** user.address.city, and user.address is undefined: why? */
function isNothing(m, now, h, k, what) {
  const { raw, name, say } = h, r = raw(k), word = r === 'n' ? 'null' : 'undefined', s = m.s.get(k);
  m.show(k, now);
  if (s.kind === 'name' && s.name === 'this') {
    const c = m.p.calls[now.call], up = c && c.via >= 0 ? m.s.get(m.t.a[c.via]) : null;
    say(`this is undefined, ${what}. The function was called without its object`);
    // const press = counter.up;  or setTimeout(counter.up, 100): there the function was taken without its object
    const short = c ? c.fn.split('.').pop() : '', taken = m.s.list.filter(q => q && q.kind === 'attr' && q.name === short && !(m.s.get(q.up) || {}).set && !((m.s.get(q.up) || {}).kind === 'call' && m.s.get(q.up).of === q.id)).map(q => ({ q, e: m.p.lastAt(q.id, now.e, -1, [m.OP.a]) })).filter(y => y.e >= 0).sort((a, b) => b.e - a.e)[0];
    if (taken) m.stops.push({ kind: 'setting', made: true, why: `here .${short} is taken out of its object. Alone, it does not know its object any more`, step: m.p.stepOf[taken.e], file: m.s.pathOf(taken.q), line: taken.q.line });
    if (up) m.stops.push({ kind: 'setting', made: !taken, why: c.own_ ? `${c.fn}() is called here without an object before the point` : `${up.name}() calls ${c.fn}() alone, without its object`, step: c.by, file: m.s.pathOf(up), line: up.line });
    return true;
  }
  if (s.kind === 'item' && r === 'U') {
    const o = h.object(s.of), key = raw(s.key), size = o && o.kind === 'list' ? m.d.size(o, now.e) : -1;
    if (size >= 0 && key && /^[if]/.test(key)) {
      const at = m.d.text(key, now.e);
      if (+at >= size || +at < 0 || !Number.isInteger(+at)) {
        say(size ? `place ${at} does not exist, ${name(s.of)} has only the places 0 to ${size - 1}. So it is undefined, ${what}` : `${name(s.of)} is empty, so place ${at} is undefined, ${what}`);
        m.show(s.key, now);
        if (!size) m.whyEmpty(o, now.e, name(s.of), now.call); else if (!m.follow(s.key, now)) m.follow(s.of, now);
        m.loopCheck(now, [s.key], `this check let ${name(s.key)} become ${at}`);
        return true;
      }
    }
  }
  say(`${name(k)} is ${word}, ${what}`);
  m.follow(k, now); m.notYet(now);
  const first = m.stops[0], from = first && first.site && m.s.get(first.site).from, own = from && m.text(from).startsWith(name(k) + '.');       // node = node.next in a loop: the list came to its end
  if (own) m.loopCheck(now, [k], `this loop goes on, but ${name(k)} is ${word} now`);
  // while (node.next.value !== 0): the check itself goes too far
  for (let q = s, n = 0; q && !['branch', 'function', 'module', 'line'].includes(q.kind); q = m.s.get(q.up)) {
    if (q.kind === 'while' && (n = (m.p.loops.findLast(l => l.site === q.id && l.call === now.call) || { rounds: [] }).rounds.length)) { for (const y of m.stops) y.made = false; m.stops.unshift({ kind: 'setting', made: true, why: `this check was fine for ${count(n, 'round')}, but now ${name(k)} is ${word}`, step: now.n, file: m.s.pathOf(q), line: q.line }); break; }
  }
  noKey(m);
  return true;
}

function typeError(m, now, h) {
  const { raw, object, kind, name, say, line, s } = h, t = now.x.text;
  let g;
  const is = k => k && nothing(raw(k));
  if ((g = /^Cannot (read|set) propert(?:y|ies) (?:'.*' )?of (undefined|null)(?: \((?:reading|setting) '(.*)'\))?/.exec(t))) {
    const what = g[3] || '', set = g[1] === 'set', fits = q => ['attr', 'item', 'call'].includes(q.kind) && is(q.of) && (!what || !q.name || q.name === what || q.kind === 'item');
    const q = line.find(y => fits(y) && (!set || y.set)) || line.find(fits);
    if (q) return isNothing(m, now, h, q.of, set ? `and nobody can put .${what} into ${g[2]}` : /^\d+$/.test(what) || q.kind === 'item' ? 'and it has no places or keys' : `and ${g[2]} has no .${what}`);
    const d = line.find(y => is(y.from) || is(y.value));       // const { name } = nothing
    if (d) return isNothing(m, now, h, is(d.from) ? d.from : d.value, `and ${g[2]} has no .${what}`);
  }
  if ((g = /^Cannot destructure property '(.*?)' of|^Cannot destructure '/.exec(t))) {
    const d = line.find(y => is(y.from) || is(y.value) || (y.args || []).some(a => is(a[1])));
    if (d) return isNothing(m, now, h, is(d.from) ? d.from : is(d.value) ? d.value : d.args.find(a => is(a[1]))[1], g[1] ? `so .${g[1]} can not be taken out of it` : 'so nothing can be taken out of it');
    const c = m.p.calls[now.call], f = line.find(y => y.kind === 'call');       // function draw({ size }) was called without anything
    say(`the function wants an object with ${g[1] ? '.' + g[1] : 'some fields'}, but it got ${/as it is null/.test(t) ? 'null' : 'undefined'}`);
    if (f) m.stops.push({ kind: 'setting', made: true, why: `${f.name}() is called here without this object`, step: now.n, file: m.s.pathOf(f), line: f.line });
    void c;
    return true;
  }
  if ((g = /^(.*) is not a (function|constructor)/s.exec(t)) && !/return value/.test(t)) {
    const q = line.find(y => y.kind === 'call' && (g[1] === m.s.text(m.s.get(y.of) || y) || g[1].endsWith('.' + y.name) || g[1] === y.name)) || (s && s.kind === 'call' ? s : null);
    return q ? noFunction(m, now, h, q, g[2]) : false;
  }
  if ((g = /is not iterable|Spread syntax requires/.exec(t))) {
    const strange = k => { const r = k && raw(k), o = r && m.d.objectOf(r); return r && (nothing(r) || /^[ifTF]/.test(r) || (o && ['object', 'error', 'class'].includes(o.kind)) || (o && o.type === 'Promise')) ? k : 0; };
    const k = line.map(y => strange(y.value) || strange(y.from) || strange((y.args || []).filter(a => a[0] === '*').map(a => a[1]).find(strange)) || strange((y.spread || []).find(strange)) || strange(((y.kind === 'call' && y.args) || []).map(a => a[1]).find(strange))).find(Boolean);
    if (!k) return false;
    if (is(k)) return isNothing(m, now, h, k, 'so nothing can go through it');
    const o = object(k);
    say(`${name(k)} is ${kind(raw(k))}, so nothing can go through it${promise(m, raw(k))}`); m.show(k, now);
    if (o && o.kind === 'object') m.here(`only arrays, texts, Maps and Sets go here. For an object there are Object.values(${name(k)}) and Object.entries(${name(k)})`);
    m.follow(k, now);
    return true;
  }
  if (/^Assignment to constant variable/.test(t)) {
    const q = line.find(y => y.kind === 'name' && y.set), set = q && m.s.list.find(y => y && y.kind === 'name' && y.set && y.name === q.name && y.id !== q.id && y.file === q.file);
    say(`${q ? q.name : 'this name'} was made with "const", so it can not get another value`);
    if (set) m.stops.push({ kind: 'setting', made: true, why: `${q.name} is made with "const" here`, step: m.p.stepOf[m.p.lastAt(set.id, now.e, -1)] ?? -1, file: m.s.pathOf(set), line: set.line });
    return true;
  }
  if (/^Reduce of empty array/.test(t)) { const q = line.find(y => y.kind === 'call' && /^reduce/.test(y.name) && y.of); if (!q) return false; say(`${name(q.of)} is empty, and reduce() has no first value`); m.show(q.of, now); if (object(q.of)) m.whyEmpty(object(q.of), now.e, name(q.of), now.call); return true; }
  if (/^Cannot convert undefined or null to object|^Received |Received (undefined|null)|must be (of type|an instance)/.test(t)) {
    const a = argumentWith(line, raw, nothing);
    if (a) return isNothing(m, now, h, a, `but ${(line.find(q => (q.args || []).some(y => y[1] === a)) || {}).name || 'the function'}() needs a value`);
    const b = s && s.args && s.args[0] && s.args[0][1];
    if (b && raw(b)) { say(`${s.name}() can not work with ${kind(raw(b))}${promise(m, raw(b))}`); m.show(b, now); m.follow(b, now); return true; }
  }
  if (/^Converting circular structure to JSON/.test(t)) {
    const a = argumentWith(line, raw, r => !!m.d.objectOf(r)), way = a && ring(m, m.d.objectOf(raw(a)), now.e);
    say('an object holds itself, so it can not be written as JSON');
    if (a) m.show(a, now);
    if (way) m.stops.push(...m.r.follow({ object: way.object.id, key: way.key, e: now.e }).slice(0, 1).map(q => ({ ...q, kind: 'setting', made: true, why: 'this line closes the ring' })));
    return true;
  }
  if ((g = /^Cannot (?:assign to read only property|add property|delete property) '?(\w+)'?|^Cannot set property (\w+) of .* which has only a getter/.exec(t))) {
    const q = line.find(y => y.set && y.of), o = q && object(q.of), b = o && m.r.bornIn(o);
    say(g[2] ? `.${g[2]} is only calculated ("get"), so it can not get a value` : `${q ? name(q.of) : 'this object'} can not be changed: it was made fixed`);
    if (q) m.show(q.of, now);
    if (b && b.site) m.stops.push({ kind: 'setting', made: true, why: b.site.name === 'freeze' ? 'freeze() makes it fixed here' : 'it was made here', step: m.p.stepOf[b.event], file: m.s.pathOf(b.site), line: b.site.line });
    return true;
  }
  if ((g = /^Class constructor (\w+) cannot be invoked without 'new'/.exec(t))) { say(`${g[1]} is a class. A new object of it is made with "new ${g[1]}(…)"`); m.here('here "new" is missing'); return true; }
  if ((g = /^Cannot use 'in' operator to search for '(.*)' in /.exec(t))) { const q = line.find(y => y.kind === 'compare' && y.name === 'in'); if (!q) return false; const k = q.parts[1]; say(`"in" looks for a key in an object, but ${name(k)} is ${kind(raw(k))}`); m.show(k, now); m.follow(k, now); return true; }
  if (/^Cannot mix BigInt/.test(t) && s && s.parts) { say('a BigInt (a whole number with an n at its end) and a normal number do not go together'); s.parts.forEach(k => m.show(k, now)); m.follow(s.parts.find(k => /^r/.test(raw(k) || '')) || s.parts[0], now); return true; }
  return false;
}
const promise = (m, r) => { const o = m.d.objectOf(r); return o && o.type === 'Promise' ? '. A promise gives its value later: only "await" or .then() gets it' : ''; };

/** Which field closes the ring? a.self = a */
function ring(m, start, e) {
  const go = (o, open, deep) => {
    if (deep > 30) return null;
    for (const f of m.d.fields(o, e, 200)) {
      const y = m.d.objectOf(m.p.raw(f.val));
      if (!y || y.kind === 'other' || y.kind === 'class') continue;
      if (open.includes(y)) return { object: o, key: f.key };
      const w = go(y, [...open, y], deep + 1);
      if (w) return w;
    }
    return null;
  };
  return start ? go(start, [start], 0) : null;
}

/** total(), user.getNam(), items.map(): the thing before the brackets is no function. What is it? */
function noFunction(m, now, h, q, word) {
  const { raw, object, kind, name, say } = h, { p } = m, of = q.of ? m.s.get(q.of) : null;
  if (!q.method) {                                             // total()
    if (!of) return false;
    const r = of.kind === 'name' ? valueOfName(m, of, now) || raw(q.of) : raw(q.of);
    if (nothing(r)) { say(`${name(q.of)} is ${r === 'n' ? 'null' : 'undefined'}, and not a function`); if (!m.follow(q.of, now)) wayOfName(m, of, now); noImport(m, of); return true; }
    say(`${name(q.of)} is ${r ? kind(r) : 'something else'}, and not a ${word}`);
    if (r) { m.card.bad.push({ name: name(q.of), value: m.d.text(r, now.e, name(q.of), 80) }); wayOfName(m, of, now); }
    return true;
  }
  const o = object(q.of), r = raw(q.of), key = q.name, f = o && m.d.field(o, key, now.e), mine = f && p.raw(f.val);
  m.show(q.of, now);
  if (mine && mine[0] !== 'k') {                               // user.name()
    say(`${name(q.of)}.${key} is ${kind(mine)}, and not a function`);
    m.stops.push(...m.r.follow({ object: o.id, key: f.key, e: now.e }));
    return true;
  }
  const own = o ? [...m.d.fields(o, now.e, 200).map(y => m.t.words[y.key]), ...methodsOf(m, o.type)] : [], twin = nearName(key, own) || nearName(key, LIBRARY[o ? o.kind : r ? { s: 'text', S: 'text', i: 'number', f: 'number' }[r[0]] : ''] || []);
  const array = LIBRARY.list.includes(key) && !(o && o.kind === 'list') && !twin;
  say(r ? `${o && o.kind === 'object' && /^[\w$.]{1,30}$/.test(name(q.of)) ? name(q.of) : kind(r)} has no .${key}()${twin ? `. Is it .${twin}()?` : ''}${array && !(o && o.type === 'Promise') ? `. Only an array has it${inside(m, o, now.e, name(q.of))}` : ''}${r && /^[sS]/.test(r) && /^to(Fixed|Precision|Exponential)$/.test(key) ? '. Only a number has it' : ''}${promise(m, r)}` : `${name(q.of)} has no .${key}()${twin ? `. Is it .${twin}()?` : ''}`);
  const def = twin && m.s.list.find(y => y && y.kind === 'function' && y.name.endsWith('.' + twin));
  if (twin) { m.here(`here the name .${key} is used, but only .${twin} is there`); if (def) m.stops.push({ kind: 'setting', made: false, why: `${def.name}() is made here`, step: -1, file: m.s.pathOf(def), line: def.line }); return true; }
  m.follow(q.of, now);
  if (inside(m, o, now.e, '')) { for (const y of m.stops) y.made = false; if (m.stops[0]) m.stops[0].made = true; else m.here('here the whole object is used, and not the array in it'); }       // the data is right, but the wrong part of it was taken
  if (!m.stops.some(y => y.made)) m.here(`.${key}() is used here, but it was never made`);
  return true;
}
/** data has no .map, but data.items is an array */
function inside(m, o, e, name) { const f = o && o.kind === 'object' && m.d.fields(o, e, 100).find(q => { const y = m.d.objectOf(m.p.raw(q.val)); return y && y.kind === 'list'; }); return f ? `, and ${name}.${m.t.words[f.key]} is one` : ''; }
const LIBRARY = {
  list: Object.getOwnPropertyNames(Array.prototype).filter(n => typeof Array.prototype[n] === 'function' && !(n in Object.prototype) && !['at', 'concat', 'includes', 'indexOf', 'lastIndexOf', 'slice', 'keys', 'values', 'entries', 'forEach', 'with'].includes(n)),
  text: Object.getOwnPropertyNames(String.prototype), number: Object.getOwnPropertyNames(Number.prototype), dict: ['get', 'set', 'has', 'delete', 'clear', 'keys', 'values', 'entries', 'forEach'], set: ['add', 'has', 'delete', 'clear', 'keys', 'values', 'entries', 'forEach'],
};
function methodsOf(m, type, deep = 0) { const c = m.s.list.find(q => q && q.kind === 'class' && q.name === type); return [...m.s.list.filter(q => q && q.kind === 'function' && q.class_ === type && q.name.startsWith(type + '.')).map(q => q.name.slice(type.length + 1)).filter(n => n !== 'constructor'), ...(c && c.base && deep < 9 ? methodsOf(m, c.base, deep + 1) : [])]; }

/** The value of a variable, also if the line only calls it */
function placeOfName(m, s, now) { const c = m.p.owner(m.p.calls[now.call], s), w = c && m.p.varAt(c, s.name, now.e); return w ? { c, w } : null; }
function valueOfName(m, s, now) { const q = placeOfName(m, s, now); return q ? m.p.raw(q.w.val) : null; }
function wayOfName(m, s, now) { const q = s.kind === 'name' && placeOfName(m, s, now); if (q) m.stops.push(...m.r.follow({ call: q.c.id, name: s.name, e: now.e })); else m.follow(s.id, now); }
/** const { total } = require('./bill'), and bill.js never gave "total" away */
function noImport(m, s) {
  const set = m.s.list.find(q => q && q.kind === 'name' && q.set && q.name === s.name && q.module !== undefined && q.file === s.file);
  if (!set || m.stops.some(q => q.made && q.line !== set.line)) return;
  const there = [...m.p.modules].map(([f]) => m.s.files[f]).find(f => f && javascript.isModule(f.path, set.module, m.s.pathOf(set)));
  for (const q of m.stops) q.made = false;
  const home = there && m.p.calls[m.p.modules.get(m.s.files.indexOf(there))], got = m.p.lastAt(set.id, 1e15, -1, [m.OP.w]);
  if (home && got >= 0 && home.at < got && (home.end < 0 || home.end > got)) { m.stops.push({ kind: 'setting', made: true, why: `${path.basename(there.path)} is not finished here: it waits for this file, and this file already wants ${set.what || set.name} from it. The two files need each other`, step: m.p.stepOf[got], file: m.s.pathOf(set), line: set.line }); return; }
  m.stops.push({ kind: 'setting', made: true, why: `${set.module} has no ${set.what || set.name} to give`, step: -1, file: m.s.pathOf(set), line: set.line });
  const out = there && there.lines.findIndex(l => /module\.exports|exports\.|^export\b/.test(l));
  if (there && out >= 0) m.stops.push({ kind: 'setting', made: false, why: 'here the file says what it gives to others', step: -1, file: there.path, line: out + 1 });
}

function referenceError(m, now, h) {
  const { say, line } = h, t = now.x.text;
  let g;
  if ((g = /^(\S+) is not defined/.exec(t))) {
    if (/ES module scope/.test(t)) { say(`this file is an ES module, and there ${g[1]} is not known`); m.here(`${g[1]} is used here`); return true; }
    const n = g[1], names = new Set(m.s.list.filter(q => q && ((q.kind === 'name' && q.set) || q.kind === 'function' || q.kind === 'class')).map(q => q.name.replace(/ \(line \d+\)$/, ''))), twin = nearName(n, [...names]);
    const sets = m.s.list.filter(q => q && q.kind === 'name' && q.set && q.name.replace(/ \(line \d+\)$/, '') === n);
    say(`the name ${n} is not known here${twin ? `. Is it ${twin}?` : ''}`);
    if (sets.length && !twin) m.stops.push({ kind: 'setting', made: true, why: `${n} is made here, but it is only known between these { }`, step: -1, file: m.s.pathOf(sets[0]), line: sets[0].line }); else m.here(`${n} is used here, but nobody ever made it`);
    return true;
  }
  if ((g = /^Cannot access '(.+)' before initialization/.exec(t))) {
    const set = m.s.list.find(q => q && q.set && q.name.replace(/ \(line \d+\)$/, '') === g[1] && q.kind === 'name') || m.s.list.find(q => q && (q.kind === 'class' || q.kind === 'function') && q.name === g[1]);
    say(`${g[1]} has no value yet: the line that makes it did not run before`);
    if (set) m.stops.push({ kind: 'setting', made: true, why: `${g[1]} is only made here`, step: -1, file: m.s.pathOf(set), line: set.line });
    return true;
  }
  if (/Must call super constructor/.test(t)) {
    const f = m.s.functionOf((line[0] || {}).id);
    say('this class extends another one, so its constructor must call super() before it uses "this"');
    if (f && f.kind === 'function') m.stops.push({ kind: 'setting', made: true, why: 'in this constructor super() is missing, or it comes too late', step: -1, file: m.s.pathOf(f), line: f.line });
    return true;
  }
  return false;
}

/** JSON.parse got a text that is no JSON */
function json(m, now, h) {
  const { raw, say, line, name } = h, q = line.find(y => y.kind === 'call' && y.name === 'parse' && y.args[0]);
  if (!q || !/JSON/.test(now.x.text)) return false;
  const a = q.args[0][1], r = raw(a), v = r && m.d.parse(r);
  say(nothing(r) ? `${name(a)} is ${r === 'n' ? 'null' : 'undefined'}, and that is no JSON text` : v && v.plain === '' ? 'JSON.parse() got an empty text' : m.d.objectOf(r || 'u') ? `${name(a)} is ${h.kind(r)} already, and not a JSON text` : `this text is not correct JSON: ${now.x.text}`);
  m.show(a, now); m.follow(a, now);
  return true;
}

/** assert.equal(total, 5) */
function checked(m, now, h) {
  const { say, line } = h, q = line.find(y => y.kind === 'call' && y.args && y.args.length), text = now.x.text.split('\n').filter(Boolean);
  m.card.status = 'stopped_itself';
  say(`the check ${q ? m.text(q.id).slice(0, 80) : 'assert'} was not true${text.length && !/^Expected values|^The expression/.test(text[0]) ? ': ' + text[0].slice(0, 120) : ''}`);
  if (!q) return;
  const site = q.args.map(a => a[1]).find(k => k && m.s.get(k).kind !== 'const');
  if (site) { m.useParts(site, now, true); }
}

/** A file, a port, a server: the world outside said no */
function outside(m, now, h) {
  const { x } = now, { say, line, raw } = h, f = x.path !== undefined ? quote(x.path) : (/'(.*?)'/.exec(x.text) || [])[0] || '';
  const what = { ENOENT: `there is no file or folder ${f}`, EACCES: `the program may not use ${f || 'this'}`, EPERM: `the program may not do this${f ? ' with ' + f : ''}`, EISDIR: `${f || 'this'} is a folder, not a file`, ENOTDIR: `${f || 'this'} is not a folder`, EEXIST: `${f || 'this'} is already there`, EADDRINUSE: `another program already uses this port (${(/:(\d+)/.exec(x.text) || [])[1] || '?'})`, ECONNREFUSED: 'nobody answers at this address', ENOTFOUND: 'there is no computer with this name', ETIMEDOUT: 'the other computer did not answer in time' }[x.code];
  if (!what) return false;
  say(what.trim());
  const a = argumentWith(line, raw, r => r[0] === 's' && x.path !== undefined && (JSON.parse(r.slice(1)) === x.path || x.path.endsWith(JSON.parse(r.slice(1)))));
  if (a) { m.show(a, now); m.follow(a, now); }
  return true;
}

// ---------------------------------------------------------------- undefined and NaN, long before anything fails. The trail asks this

/** obj.name gave undefined, because there is no such thing. Fills the stop */
javascript.missing = (r, stop, s, at, call) => {
  const { p, t, d } = r, x = p.objects.get(t.on[at]), key = t.keyAt(at), of = r.s.text(r.s.get(s.of)).slice(0, 40);
  stop.kind = 'missing'; stop.val = 'U';
  if (!x) { stop.why = `${of} has no .${key}, so this is undefined`; return null; }
  if (x.type === 'Promise') { stop.why = `${of} is a promise, so it has no .${key}. It is undefined`; return { site: s.of, event: at, call }; }
  if (x.kind === 'list') {
    const n = d.size(x, at);
    if (/^-?[\d.]+$/.test(key)) { stop.why = n ? `place ${key} does not exist, ${of} has only the places 0 to ${n - 1}. So this is undefined` : `${of} is empty, so place ${key} is undefined`; stop.parts = [s.key].filter(Boolean); return n && s.key ? { site: s.key, event: at, call } : null; }
    stop.why = key === 'size' || key === 'count' ? `an array has no .${key}, but it has .length. So this is undefined` : `an array has no .${key}, so this is undefined`;
    return null;
  }
  const names = d.fields(x, at, 300).map(f => t.words[f.key]), twin = nearName(key, x.kind === 'dict' ? ['size'] : names);
  const shown = k => (s.kind === 'item' ? quote(k) : '.' + k);
  stop.why = `${of} has no ${shown(key)}${twin ? `, but it has ${shown(twin)}` : ''}. So this is undefined`;
  if (x.kind !== 'object') return null;
  // Do other objects like this one have it? Then this object was made in the wrong way, and not the name is wrong
  const others = [...p.objects.values()].filter(y => y !== x && y.kind === 'object' && y.type === x.type && y.order.some(k => t.words[k] === key) && names.some(n => n !== twin && y.order.some(k => t.words[k] === n))), b = r.bornIn(x);
  if (s.kind === 'item' && s.key && r.s.get(s.key).kind !== 'const') return { site: s.key, event: at, call };      // prices[name]: the name is strange
  if (others.length && b.site) return { stop: { kind: 'setting', made: true, why: `this object was made without .${key}${twin ? `, but with .${twin}` : ''}`, step: p.stepOf[b.event], event: b.event, call: b.call, site: placeInside(r, b, x), file: r.s.pathOf(b.site) } };
  return null;
};
/** [{ a: 1 }, { b: 2 }]: the line of this one object */
const placeInside = (r, b, x) => { const s = b.site; if (s.kind !== 'build' || s.name !== 'list') return s.id; const list = r.d.objectOf(r.valueOf(s.id, b.event + 1, b.call) || 'u'), i = list ? r.d.fields(list, b.event, 500).findIndex(f => r.p.raw(f.val) === 'o' + x.id) : -1; return i >= 0 && s.parts[i] ? s.parts[i] : s.id; };

/** NaN only comes from a part that is no number itself. "05" comes from a text that looks like a number, and + glues it. Gives the part to follow */
javascript.blame = (r, s, raw, at, call) => {
  if (s.kind !== 'math' || !s.parts) return 0;
  const value = k => r.valueOf(k, at, call), all = s.parts.map(k => [k, k && value(k)]).filter(q => q[1]);
  if (/^f(NaN|-?Infinity)$/.test(raw) && /^[/%]$/.test(s.name) && all.length === 2 && all[1][1] === 'i0' && /^[if]/.test(all[0][1])) return r.s.get(all[1][0]).kind === 'const' ? 0 : all[1][0];      // 0 / 0
  if (raw === 'fNaN') { const bad = all.find(q => q[1] === 'U') || all.find(q => q[1] === 'fNaN') || all.find(q => /^[sSko]/.test(q[1])); return bad ? bad[0] : 0; }
  if (/^s/.test(raw) && s.name === '+') {
    const text = all.find(q => /^s/.test(q[1]) && r.s.get(q[0]).kind !== 'const' && isTextNumber(JSON.parse(q[1].slice(1)))), other = all.find(q => /^[if]/.test(q[1]));
    if (text && (other || all.length === 2 && all.every(q => /^s/.test(q[1]) && isTextNumber(JSON.parse(q[1].slice(1)))))) return text[0];
  }
  return 0;
};

/** Functions of JavaScript that surprise people. Only if it really happened in this run */
javascript.gave = (r, s, raw, c, call) => {
  const of = s.method ? r.valueOf(s.of, c, call) : null;
  if (/^(test|exec)$/.test(s.name) && of && /^r"\/.*\/[a-z]*g[a-z]*"$/.test(of) && (raw === 'F' || raw === 'n')) return { why: `${s.name}() found nothing. A pattern with "g" remembers where it stopped, and the next ${s.name}() goes on there, not at the beginning`, site: s.of, event: c, call };
  if (/^(exec|match)$/.test(s.name) && raw === 'n' && s.args[0]) {
    const text = s.name === 'exec' ? s.args[0][1] : s.of, v = r.valueOf(text, c + 400, call) || r.valueOf(text, c, call), shown = v ? r.d.text(v, c, '', 40) : 'the text';
    return { why: `${s.name}() found nothing: the pattern does not fit ${shown}`, ...(r.s.get(text).kind === 'const' ? {} : { site: text, event: c + 400, call }) };
  }
  if (/^(includes|indexOf)$/.test(s.name) && (raw === 'F' || raw === 'i-1') && s.method && s.args[0]) {
    const list = r.d.objectOf(of || 'u'), x = r.d.objectOf(r.valueOf(s.args[0][1], c + 400, call) || 'u');
    if (list && x && x.kind !== 'other' && r.d.fields(list, c, 300).some(f => { const y = r.d.objectOf(r.p.raw(f.val)); return y && y !== x && y.kind === x.kind && r.d.object(y, c, 200) === r.d.object(x, c, 200); })) return { why: `${s.name}() looks for the very same object, not for one that looks the same` };
  }
  return null;
};
/** ['10', '20'].map(parseInt) */
javascript.born = (r, s, k) => (s.name === 'map' && s.args[0] && r.s.text(r.s.get(s.args[0][1])) === 'parseInt' && k !== '0' ? 'map() gives parseInt() two things: the text and the number of its place. parseInt() takes the second one as the kind of number (2 = binary)' : null);
/** prices.sort() moved a number. Without a function it compares texts: "10" comes before "5" */
javascript.moved = (r, s, x, w) => {
  if (s.name !== 'sort' || s.args.length) return null;
  const v = r.d.fields(x, w.event + 5000, 2000).map(f => r.p.raw(f.val)), n = v.map(q => (/^[if]/.test(q) ? Number(q.slice(1)) : NaN)), k = n.findIndex((q, i) => i && q < n[i - 1]);
  return n.length && !n.some(Number.isNaN) && k > 0 ? `sort() without a function compares numbers like texts: "${n[k - 1]}" comes before "${n[k]}"` : null;
};
/** `${user}`: an object has no text of its own */
javascript.inText = (name, x) => (x.kind === 'object' ? `${name} is an object. Inside a text it only becomes "[object Object]"` : `${name} is put into a text here`);
/** if (door.locked = true): this gives a value and always has the same answer */
javascript.oddCheck = (r, test) => { const s = r.s.get(test), v = s && s.kind === 'walrus' && r.s.get(s.parts[0]); return v && v.kind === 'const' ? 'one = gives a value. It does not compare, so the answer is always the same. Two values are compared with ===' : null; };

// ---------------------------------------------------------------- how console.log() writes a list

const squeeze = javascript.squeeze = t => t.replace(/\s+/g, '');      // console.log breaks long lists into lines. Without the spaces it is always the same text
/** The text of a list or an object as console.log() writes it, without spaces, and where every value stands in it */
javascript.written = (d, raw, e) => {
  const leaves = [];
  let text = '', n = 0;
  const go = (r, way, deep) => {
    if (++n > 3000) throw new Error('too long');
    const v = d.parse(r), from = text.length, leaf = () => { if (way.length) leaves.push({ from, to: text.length, text: v.kind === 'object' ? text.slice(from) : v.text, path: way }); };
    if (v.kind !== 'object') { text += r[0] === 'k' ? squeeze(`[${/^class /.test(v.text) ? v.text : v.text.replace(/^function (.*)$/, 'Function: $1').replace(/^a function$/, 'Function (anonymous)')}]`) : v.plain !== undefined ? squeeze(way.length ? repr(v.plain) : v.plain) : squeeze(v.text.replace(/^Date /, '')); leaf(); return; }
    const x = d.p.objects.get(v.object);
    if (!x || !['list', 'dict', 'set', 'object'].includes(x.kind)) throw new Error('not a list');
    const all = d.fields(x, e).filter(f => !(x.kind === 'object' && t0(d, f)[0] === '#')), size = d.size(x, e);
    if (x.kind !== 'object' && all.length !== size) throw new Error('not complete');
    if (deep > 2) { text += x.kind === 'list' ? (all.length ? '[Array]' : '[]') : x.kind === 'object' && !all.length ? '{}' : `[${x.type}]`; leaf(); return; }
    text += x.kind === 'list' ? (x.type === 'Array' ? '[' : `${x.type}(${size})[`) : x.kind === 'object' ? (x.type === 'Object' ? '{' : `${x.type}{`) : `${x.type}(${size}){`;
    if (x.kind === 'list' && size > 100) throw new Error('too long');
    all.forEach((f, i) => {
      if (i) text += ',';
      const here = [...way, { object: x, key: f.key }], key = t0(d, f);
      if (x.kind === 'dict') { go(key, here, deep + 1); text += '=>'; }
      if (x.kind === 'object') text += (/^[A-Za-z_$][\w$]*$/.test(key) ? key : squeeze(repr(key))) + ':';
      go(x.kind === 'set' ? key : d.p.raw(f.val), here, deep + 1);
    });
    text += x.kind === 'list' ? ']' : '}';
    if (!all.length) leaf();
  };
  try { go(raw, [], 0); } catch { return null; }
  return { text, leaves };
};
const t0 = (d, f) => d.word(f.key);
const repr = t => { const q = !t.includes("'") ? "'" : !t.includes('"') ? '"' : !t.includes('`') ? '`' : "'"; return q + t.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r').split(q).join(q === "'" ? "\\'" : q) + q; };
