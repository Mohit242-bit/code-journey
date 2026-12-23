'use strict';
// The words of Python: how values are written, and what its error messages mean.
const quote = t => `"${t}"`;

const NAMES = { list: 'list', tuple: 'tuple', dict: 'dictionary', set: 'set', deque: 'deque' };
const AN = t => (/^[aeiou]/i.test(t) ? 'an ' : 'a ') + t;

const python = {
  id: 'python', title: () => '', name: 'Python', none: 'None', yes: 'True', no: 'False', self: 'self',
  float: t => t,
  brackets: (kind, type) => (kind === 'tuple' ? (type === 'tuple' ? ['(', ')'] : [type + '(', ')']) : kind === 'dict' ? (type === 'dict' ? ['{', '}'] : [type + '({', '})']) : kind === 'set' ? (type === 'set' ? ['{', '}'] : [type + '({', '})']) : kind === 'deque' ? ['deque([', '])'] : type === 'list' ? ['[', ']'] : [type + '([', '])']),
  empty: (kind, type) => (kind === 'tuple' ? '()' : kind === 'dict' ? (type === 'dict' ? '{}' : `${type}({})`) : kind === 'set' ? `${type}()` : kind === 'deque' ? 'deque([])' : type === 'list' ? '[]' : `${type}([])`),
  object: type => [type + '(', ')'], field: (name, v) => `${name}=${v}`, entry: (k, v) => `${k}: ${v}`,
  other: type => ({ generator: 'a generator', dict_keys: 'the keys', dict_values: 'the values', dict_items: 'the keys and values', TextIOWrapper: 'an open file', map: 'a map', filter: 'a filter', zip: 'a zip', enumerate: 'an enumerate', list_iterator: 'an iterator', coroutine: 'a coroutine', NoneType: 'None' }[type] || AN(type)),
  klass: type => `class ${type}`,
  typeOf: (raw, x) => (x ? x.type : { i: 'int', f: 'float', s: 'str', S: 'str', b: 'bytes', T: 'bool', F: 'bool', n: 'NoneType', r: 'value' }[raw[0]] || ''),
  // "a list", "the text", "None"
  kindOf: (raw, x) => (x ? (NAMES[x.kind] ? 'a ' + NAMES[x.kind] : x.kind === 'class' ? `the class ${x.type}` : x.kind === 'object' ? AN(x.type) : python.other(x.type)) : { i: 'a whole number', f: 'a number with a point', s: 'a text', S: 'a text', b: 'bytes', T: 'True or False', F: 'True or False', n: 'None', k: 'a function' }[raw[0]] || 'a value'),
  boxName: kind => NAMES[kind] || kind,
};
python.title = type => type;

module.exports = { python, quote, AN };

// ---------------------------------------------------------------- what an exception means

python.prints = /^(print|write|writelines)$/;
python.pieceOf = (k, args) => Math.floor(k / 2);               // print("a", b): the text "a", a space, b, the end of the line
python.isCheck = x => x.type === 'AssertionError';
python.exits = x => x.type === 'SystemExit';

/** Fills the card for an exception that nobody caught. m: the maker of the card, now: { x: exception, site: the part of the line that failed, e, call } */
python.failure = (m, now) => {
  const { card } = m, { x, site: s } = now, raw = k => (k ? m.raw(k, now) : null), kind = r => python.kindOf(r, m.d.objectOf(r)), name = k => m.text(k), say = t => { card.why = t; };
  const none = (k, what) => {
    say(`${name(k)} is None, ${what}`); m.show(k, now); m.follow(k, now);
    const first = m.stops[0], from = first && first.site && m.s.get(first.site).from, own = from && m.text(from).startsWith(name(k) + '.');       // node = node.next in a loop: the list came to its end
    if (own) m.loopCheck(now, [k], `this loop goes on, but ${name(k)} is None now`);
    noKey(m);
  };
  const nones = (s && s.parts || []).filter(k => raw(k) === 'n');
  switch (x.type) {
    case 'ZeroDivisionError': {
      say('divided by zero');
      if (s && s.kind === 'math') { m.show(s.parts[1], now); m.follow(s.parts[1], now); } else if (s && s.args) { const a = s.args.find(q => m.sizeOf(raw(q[1])) === 0 && m.d.objectOf(raw(q[1]))); if (a) m.whyEmpty(m.d.objectOf(raw(a[1])), now.e, name(a[1]), now.call); }
      return;
    }
    case 'IndexError': {
      if (s && s.kind === 'item') {
        const list = raw(s.of), key = raw(s.key), n = m.sizeOf(list), what = m.d.objectOf(list) || (list && /^[sS]/.test(list)) ? name(s.of) : 'it';
        say(n ? `place ${key ? m.d.text(key, now.e) : name(s.key)} does not exist, ${what} has only the places 0 to ${n - 1}` : `${what} is empty, so it has no place ${key ? m.d.text(key, now.e) : name(s.key)}`);
        m.show(s.key, now); m.show(s.of, now);
        const o = m.d.objectOf(list);
        if (!n && o) m.whyEmpty(o, now.e, name(s.of), now.call); else if (!m.follow(s.key, now)) m.follow(s.of, now);
        m.loopCheck(now, [s.key], `this check let ${name(s.key)} become ${key ? m.d.text(key, now.e) : 'too big'}`);
        return;
      }
      if (s && s.kind === 'call') { const of = s.method ? s.of : s.args[0] && s.args[0][1], o = of && m.d.objectOf(raw(of)); if (o && !m.d.size(o, now.e)) { say(`${name(of)} is empty, so ${s.name}() has nothing to give`); m.show(of, now); m.whyEmpty(o, now.e, name(of), now.call); m.loopCheck(now, [of], `this check lets the loop go on, but ${name(of)} is empty`); return; } }
      break;
    }
    case 'KeyError': {
      const key = x.key, o = s && s.kind === 'item' ? m.d.objectOf(raw(s.of)) : s && s.method ? m.d.objectOf(raw(s.of)) : null, k = s && s.kind === 'item' ? s.key : s && s.args && s.args[0] && s.args[0][1], shown = key ? m.d.keyText(key, now.e) : x.text, twin = o ? near(m, o, key, now.e) : null;
      say(`there is no key ${shown}${s && (s.kind === 'item' || s.method) ? ` in ${name(s.of)}` : ''}${twin ? twin.text : ''}`);
      if (k) m.show(k, now);
      if (s && s.of) m.show(s.of, now);
      if (!(k && m.follow(k, now)) && s && s.of && o) { if (!m.d.size(o, now.e)) m.whyEmpty(o, now.e, name(s.of), now.call); else m.follow(s.of, now); }
      if (twin) twinLine(m, o, twin, now.e);
      return;
    }
    case 'AttributeError': {
      const of = s && (s.kind === 'attr' || s.kind === 'call') ? s.of : 0, r = raw(of), what = x.name || (s && s.name) || '';
      if (r === 'n') { none(of, `and None has no .${what}`); return; }
      const o = m.d.objectOf(r || 'u');
      if (of && r) {
        say(`${kind(r)} has no .${what}${x.near ? `. Is it .${x.near}?` : ''}`);
        m.show(of, now);
        const twin = o && x.near && m.d.field(o, x.near, now.e);
        if (twin) { const way = m.r.follow({ object: o.id, key: twin.key, e: now.e }); if (way[0]) m.stops.push({ ...way[0], kind: 'setting', why: `the similar name .${x.near} gets its value here`, made: true }); }
        if (o && !twin && forgotten(m, x, o, what)) return;
        if (o && o.kind === 'object') { const b = m.r.bornIn(o); m.follow(of, now); if (!m.stops.some(q => q.made) && b.site) m.stops.push({ kind: 'setting', why: `this ${o.type} was made here`, made: true, step: m.p.stepOf[b.event], file: m.s.pathOf(b.site), line: b.site.line }); } else m.follow(of, now);
        return;
      }
      break;
    }
    case 'TypeError': return typeError(m, now, { raw, kind, name, say, none, nones });
    case 'NameError': case 'UnboundLocalError': {
      const n = x.name || (/name '(\w+)'|variable '(\w+)'/.exec(x.text) || []).slice(1).find(Boolean) || '', fn = s && m.s.functionOf(s.id), sets = m.s.list.filter(q => q && q.kind === 'name' && q.set && q.name === n && fn && m.s.functionOf(q.id) === fn);
      if (x.type === 'UnboundLocalError' && sets.length) {
        say(`${n} has no value yet. It belongs to this function, because line ${sets[0].line} sets it, but that line did not run before`);
        for (const q of sets.slice(0, 3)) m.stops.push({ kind: 'setting', why: `this line makes ${n} a variable of ${fn.kind === 'module' ? 'the file' : fn.name + '()'}`, made: q === sets[0], step: -1, file: m.s.pathOf(q), line: q.line });
        return;
      }
      say(`the name ${n} is not known here${x.near ? `. Is it ${x.near}?` : ''}`);
      if (sets.length) m.stops.push({ kind: 'setting', why: `${n} gets its value here, but this line did not run before`, made: true, step: -1, file: m.s.pathOf(sets[0]), line: sets[0].line });
      else m.here(`${n} is used here, but nobody ever gave it a value`);
      return;
    }
    case 'ValueError': {
      if (s && s.kind === 'call' && s.args.length) {
        const a = s.args[0][1], r = raw(a), t = r && m.d.text(r, now.e);
        if (/^(int|float|complex|Decimal)$/.test(s.name) && r) { say(`${s.name}() got ${t}, and that is not ${s.name === 'int' ? 'a whole number' : 'a number'}`); m.show(a, now); m.follow(a, now); return; }
        if (/^(remove|index)$/.test(s.name) && s.method) { say(`${t || name(a)} is not in ${name(s.of)}`); m.show(a, now); m.show(s.of, now); if (!m.follow(a, now)) m.follow(s.of, now); return; }
        const o = m.d.objectOf(r || 'u');
        if (/^(max|min)$/.test(s.name) && o && !m.d.size(o, now.e)) { say(`${s.name}() got nothing, because ${name(a)} is empty`); m.show(a, now); m.whyEmpty(o, now.e, name(a), now.call); return; }
        say(`${s.name}() did not take this value: ${x.text}`); m.show(a, now); m.follow(a, now); return;
      }
      const u = /unpack \(expected (?:at least )?(\d+)(?:, got (\d+))?\)/.exec(x.text), line = s && m.s.statement(s.id);
      if (u && line) { const v = line.value, r = raw(v), n = u[2] || m.sizeOf(r) || 'more'; say(line.kind === 'for' ? `there are ${u[1]} names after "for", but the thing has ${u[2] ? u[2] : 'another number of'} parts` : `there are ${u[1]} names on the left, but ${n} values on the right`); m.show(v, now); m.follow(v, now); return; }
      break;
    }
    case 'RecursionError': {
      const list = m.selfCalls(now.n);
      say('a function calls itself and never stops');
      if (list) m.stops.push(...list);
      return;
    }
    case 'FileNotFoundError': case 'IsADirectoryError': case 'NotADirectoryError': case 'PermissionError': case 'FileExistsError': {
      const f = /'(.*?)'/.exec(x.text), a = s && s.args && s.args[0] && s.args[0][1];
      say({ FileNotFoundError: `there is no file or folder ${f ? quote(f[1]) : ''}`, IsADirectoryError: `${f ? quote(f[1]) : 'this'} is a folder, not a file`, PermissionError: `the program may not use ${f ? quote(f[1]) : 'this file'}`, FileExistsError: `${f ? quote(f[1]) : 'this'} is already there`, NotADirectoryError: `${f ? quote(f[1]) : 'this'} is not a folder` }[x.type].trim());
      if (a) { m.show(a, now); m.follow(a, now); }
      return;
    }
    case 'ModuleNotFoundError': say(`the module ${x.name || (/'(.+?)'/.exec(x.text) || [])[1] || ''} is not there: it is not installed for this Python, and the project has no file with this name`); return;
    case 'ImportError': say(x.text); return;
    case 'StopIteration': say('next() was called, but nothing is left'); if (s && s.args && s.args[0]) m.follow(s.args[0][1], now); return;
    case 'KeyboardInterrupt': say('stopped with Ctrl+C'); return;
    default:
  }
  say(`${x.type}${x.text ? ': ' + (x.text.length > 200 ? x.text.slice(0, 200) + '…' : x.text) : ''}`);
  if (s) { const parts = m.r.parts({ parts: [s.id], event: now.e, call: now.call }).slice(0, 3); const list = parts.length ? parts : m.r.parts({ parts: [...(s.args || []).map(a => a[1]), ...(s.parts || []), s.of, s.key].filter(Boolean), event: now.e, call: now.call }).slice(0, 3); for (const q of list) m.show(q.site, now); if (list.length) m.follow(list[0].site, now); }
};

// class Dog(Animal) has its own __init__, and it does not call the one of Animal: then .name never gets a value
function forgotten(m, x, o, what) {
  const sets = m.s.list.find(q => q && q.kind === 'attr' && q.set && q.name === what && /^self$/.test(m.text(q.of)) && (x.bases || []).slice(1).includes(m.s.functionOf(q.id).class_)), base = sets && m.s.functionOf(sets.id);
  if (!base || base.name.split('.').pop() !== '__init__') return false;
  const mine = m.s.list.find(q => q && q.kind === 'function' && q.name === `${o.type}.__init__`), call = mine && m.p.calls.find(c => c.site === mine.id && c.args[0] && m.p.raw(c.args[0].val) === 'o' + o.id);
  if (!mine || m.p.calls.some(c => c.site === base.id && c.args[0] && m.p.raw(c.args[0].val) === 'o' + o.id)) return false;
  m.card.why += `. ${base.name}() would set it, but ${mine.name}() does not call super().__init__()`;
  m.stops.push({ kind: 'setting', made: true, why: `this __init__ never calls ${base.name}()`, step: call ? call.first : -1, file: m.s.pathOf(mine), line: mine.line }, { kind: 'setting', made: false, why: `.${what} would get its value here, but this line did not run`, step: -1, file: m.s.pathOf(sets), line: sets.line });
  return true;
}
// settings.get("height") gives None, because there is no such key
function noKey(m) {
  const last = m.stops[m.stops.length - 1], at0 = last && last.kind === 'library_gave' && last.lib === 'get' && last.site ? m.s.get(last.site) : null, s = at0 && at0.kind !== 'call' && at0.from ? m.s.get(at0.from) : at0;
  if (!s || !s.method || !s.args.length) return;
  const at = { e: last.event, call: last.call }, o = m.d.objectOf(m.raw(s.of, at) || 'u'), key = m.raw(s.args[0][1], at);
  if (!o || o.kind !== 'dict' || !key || (m.t.known.has(key) && m.p.fieldAt(o, m.t.known.get(key), last.event))) return;
  const twin = near(m, o, key, last.event);
  Object.assign(last, { kind: 'setting', why: `${m.text(s.of)} has no key ${m.d.keyText(key, last.event)}${twin ? twin.text : ''}, so get() gives None` });
  if (twin) twinLine(m, o, twin, last.event);
}
function twinLine(m, o, twin, e) { const q = m.r.follow({ object: o.id, key: twin.key, e })[0]; if (q) m.stops.push({ ...q, kind: 'setting', made: false, why: `the similar key ${m.d.keyText(m.t.words[twin.key], e)} is put in here` }); }

// Is there a key that looks almost the same?  "Tom" and "tom", 1 and "1"
function near(m, o, key, e) {
  if (!key || o.kind !== 'dict') return null;
  const v = m.d.parse(key), low = t => String(t).trim().toLowerCase();
  for (const f of m.d.fields(o, e, 500)) {
    const k = m.d.parse(m.t.words[f.key]);
    if (v.plain !== undefined && k.plain !== undefined && k.plain !== v.plain && (low(k.plain) === low(v.plain) || close(low(k.plain), low(v.plain)))) return { key: f.key, text: `, but there is ${k.text}` };
    if (v.plain !== undefined && k.plain === undefined && k.text === v.plain.trim()) return { key: f.key, text: `. It has the number ${k.text}, but the key here is the text ${v.text}` };
    if (v.plain === undefined && k.plain !== undefined && k.plain.trim() === v.text) return { key: f.key, text: `. It has the text ${k.text}, but the key here is the number ${v.text}` };
  }
  return null;
}
function close(a, b) {                                         // at most one letter is different, too much, or missing
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 3) return false;
  let i = 0, j = 0; while (a[i] !== undefined && a[i] === b[i]) i++; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1 || (a.length === b.length && a.length - i - j === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
}

function typeError(m, now, { raw, kind, name, say, none, nones }) {
  const { x, site: s } = now, t = x.text;
  let g;
  if (/^'NoneType' object is not (subscriptable|iterable|callable)|NoneType' object does not support item/.test(t) && s) {
    const k = s.kind === 'for' ? s.value : s.kind === 'item' || s.kind === 'call' && !s.args.some(a => raw(a[1]) === 'n') ? s.of : s.kind === 'call' ? s.args.find(a => raw(a[1]) === 'n')[1] : s.value || nones[0];
    if (k && raw(k) === 'n') return none(k, /subscriptable|support/.test(t) ? 'and None has no places or keys' : /iterable/.test(t) ? 'so nothing can go through it' : 'and None is not a function');
  }
  if (s && (s.kind === 'math' || s.kind === 'compare')) {
    if (nones.length) return none(nones[0], s.kind === 'math' ? 'and nobody can calculate with None' : 'and None cannot be smaller or bigger than something');
    const [a, b] = s.parts, r = [raw(a), raw(b)];
    if (r[0] && r[1]) {
      say(s.kind === 'math' ? `${kind(r[0])} and ${kind(r[1])} do not go together with ${s.name}` : `${kind(r[0])} and ${kind(r[1])} cannot be compared with ${s.name}`);
      m.show(a, now); m.show(b, now);
      // the text is usually the strange one: a number that nobody changed into a number
      const first = /^[sS]/.test(r[1]) && !/^[sS]/.test(r[0]) ? b : /^[sS]/.test(r[0]) && !/^[sS]/.test(r[1]) ? a : m.s.get(b).kind === 'const' ? a : b, second = first === a ? b : a;
      if (!m.follow(first, now)) m.follow(second, now); else m.further.push(...m.r.ofSite(second, now.e, now.call));
      return;
    }
  }
  if ((g = /^(?:.*\.)?([\w<>]+)\(\) (missing \d+ required (?:positional|keyword-only) arguments?: (.*)|takes (?:from \d+ to )?(\d+) positional arguments? but (\d+) (?:was|were) given|got an unexpected keyword argument '(\w+)'|got multiple values for argument '(\w+)')/.exec(t))) {
    const f = m.s.list.find(q => q && q.kind === 'function' && (q.name === g[1] || q.name.endsWith('.' + g[1])) && (!s || !s.name || g[1] !== '__init__' || q.name.startsWith(s.name + '.'))), self = f && f.class_ ? 1 : 0;
    if (f && f.class_ && !f.params.length && g[4] === '0') { say(`${g[1]}() belongs to the class ${f.class_}, but it has no parameter self. Python always gives the object as the first value`); m.stops.push({ kind: 'setting', why: 'here self is missing', made: true, step: -1, file: m.s.pathOf(f), line: f.line }); return; }
    say(g[3] ? `${g[1]}() needs ${g[3].replace(/'/g, '')}, but the call does not give it` : g[4] ? `${g[1]}() takes ${count(g[4] - self, 'value')}, but the call gives ${g[5] - self}` : g[6] ? `${g[1]}() has no parameter ${g[6]}` : `${g[1]}() got ${g[7]} two times`);
    if (f) m.stops.push({ kind: 'setting', why: `here ${g[1]}() says what it needs`, made: true, step: -1, file: m.s.pathOf(f), line: f.line });
    return;
  }
  if ((g = /^'(\w+)' object is not (subscriptable|iterable|callable)/.exec(t)) && s) {
    const k = s.kind === 'for' ? s.value : g[2] === 'callable' || s.kind === 'item' ? s.of : s.kind === 'call' ? (s.args.find(a => /^[ifTF]/.test(raw(a[1]) || '')) || s.args[0] || [])[1] : s.value;
    if (k) {
      const r = raw(k), what = r ? kind(r) : `a ${g[1]}`;
      say(`${name(k)} is ${what}${g[2] === 'callable' ? ', and not a function, so it cannot be called' : g[2] === 'iterable' ? ', so nothing can go through it' : ', so it has no places or keys'}`);
      m.show(k, now);
      if (g[2] === 'callable' && m.s.get(k).kind === 'name' && !r) { const set = m.s.list.find(q => q && q.kind === 'name' && q.set && q.name === name(k)); if (set) m.stops.push({ kind: 'setting', why: `${name(k)} got another value here`, made: true, step: -1, file: m.s.pathOf(set), line: set.line }); } else m.follow(k, now);
      return;
    }
  }
  if (/indices must be integers/.test(t) && s && s.kind === 'item') { const r = raw(s.key); say(`${name(s.of)} needs a whole number between the brackets, but ${name(s.key)} is ${r ? kind(r) : 'something else'}`); m.show(s.key, now); m.show(s.of, now); if (!m.follow(s.key, now)) m.follow(s.of, now); return; }
  if ((g = /^'(\w+)' object does not support item (assignment|deletion)/.exec(t)) && s) { const r = raw(s.of); say(`${r ? kind(r) : 'this'} cannot be changed after it was made`); m.show(s.of, now); m.follow(s.of, now); return; }
  if (/^unsupported operand type\(s\) for \+: '(int|float)' and '(\w+)'/.test(t) && s && s.kind === 'call' && s.name === 'sum' && s.args[0]) {
    const a = s.args[0][1], o = m.d.objectOf(raw(a) || 'u'), f = o && m.d.fields(o, now.e, 5000).find(q => !/^[ifTF]/.test(m.p.raw(q.val)));
    if (f) {
      const v = m.p.raw(f.val), place = o.kind === 'set' ? '' : m.r.nameOf(o, f.key);
      say(`sum() can only add numbers, but ${name(a)}${place} is ${kind(v)}: ${m.d.text(v, now.e)}`); m.show(a, now);
      if (m.r.bornIn(o).site && f.cause === o.born) m.follow(a, now); else m.stops.push(...m.r.follow({ object: o.id, key: f.key, e: now.e }));
      return;
    }
  }
  if ((g = /unhashable type: '(\w+)'/.exec(t))) { say(`a ${{ dict: 'dictionary' }[g[1]] || g[1]} can change, so it cannot be a key or be in a set`); if (s && s.key) { m.show(s.key, now); m.follow(s.key, now); } return; }
  if ((g = /^can only join an iterable|sequence item (\d+): expected str instance, (\w+) found/.exec(t)) && s && s.args && s.args[0]) { const a = s.args[0][1], o = m.d.objectOf(raw(a) || 'u'), f = o && g[1] && m.d.field(o, g[1], now.e); say(g[1] ? `join() needs texts, but place ${g[1]} of ${name(a)} is ${f ? kind(m.p.raw(f.val)) : 'a ' + g[2]}` : t); m.show(a, now); if (f) m.stops.push(...m.r.follow({ object: o.id, key: f.key, e: now.e })); else m.follow(a, now); return; }
  say(t);
  if (s) { const list = m.r.parts({ parts: [...(s.args || []).map(a => a[1]), ...(s.parts || []), s.of, s.key, s.value].filter(Boolean), event: now.e, call: now.call }), bad = list.find(q => q.val === 'n') || list[0]; for (const q of list.slice(0, 3)) m.show(q.site, now); if (bad) m.follow(bad.site, now); }
}
const count = (n, w) => `${n} ${w}${Number(n) === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- how print() writes a list

/** The text of a list as print() writes it, and where every value stands in it: { text, leaves: [{ from, to, text, path: [{ object, key }] }] } */
python.written = (d, raw, e) => {
  const leaves = [];
  let text = '', count = 0;
  const go = (r, path) => {
    if (++count > 3000) throw new Error('too long');
    const v = d.parse(r), from = text.length;
    if (v.kind !== 'object') { text += v.plain !== undefined ? repr(v.plain) : v.text; if (path.length) leaves.push({ from, to: text.length, text: v.text, path }); return; }
    const x = d.p.objects.get(v.object), open = x && { list: '[', tuple: '(', dict: '{', set: '{' }[x.kind];
    if (!open || !['list', 'tuple', 'dict', 'set'].includes(x.type)) throw new Error('not a list');
    const all = d.fields(x, e);
    if (all.length !== d.size(x, e)) throw new Error('not complete');
    if (!all.length) { text += python.empty(x.kind, x.type); if (path.length) leaves.push({ from, to: text.length, text: text.slice(from), path }); return; }
    text += open;
    all.forEach((f, i) => {
      if (i) text += ', ';
      const here = [...path, { object: x, key: f.key }];
      if (x.kind === 'dict') { go(d.word(f.key), here); text += ': '; }
      go(x.kind === 'set' ? d.word(f.key) : d.p.raw(f.val), here);
    });
    text += { '[': ']', '(': all.length === 1 ? ',)' : ')', '{': '}' }[open];
  };
  try { go(raw, []); } catch { return null; }
  return { text, leaves };
};
const repr = t => { const q = t.includes("'") && !t.includes('"') ? '"' : "'"; return q + t.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r').split(q).join('\\' + q) + q; };
