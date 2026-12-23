'use strict';
// Values as people write them, and the data of the screen at one moment: variables, lists, tables, and the objects with their arrows.
const { parse, quote } = require('./read');
const { calculate } = require('../picture');
const { isSecret } = require('../secrets');

const BOXES = 40, THINGS = 60, WIDE = 2 ** 25, HIDDEN = '•••••• (hidden)';
const LISTS = new Set(['list', 'tuple', 'deque']), BOXED = new Set(['list', 'tuple', 'deque', 'dict', 'set']);
const short = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

// Every place where a value can be has a number, so the screen can ask about it: a variable of a call, or a field of an object
const placeOfVar = (call, word) => call * 2 * WIDE + word, placeOfField = (object, word) => (object * 2 + 1) * WIDE + word;
function placeFrom(addr) { const owner = Math.floor(addr / WIDE), word = addr % WIDE; return owner % 2 ? { object: (owner - 1) / 2, word } : { call: owner / 2, word }; }

class Data {
  /** @param {import('./play').Play} play  @param {object} lang */
  constructor(play, lang) { this.p = play; this.lang = lang; this.parsed = new Map(); }
  parse(raw) { let v = this.parsed.get(raw); if (!v) { v = parse(raw, this.lang); if (this.parsed.size > 50000) this.parsed.clear(); this.parsed.set(raw, v); } return v; }
  word(i) { return this.p.tape.words[i]; }
  objectOf(raw) { return raw[0] === 'o' ? this.p.objects.get(+raw.slice(1)) || null : null; }

  // ---------------------------------------------------------------- one value as text

  /** @returns {{text: string, kind: string, object?: any}} */
  value(raw, e, name = '', most = 60) {
    const v = this.parse(raw);
    if (name && (v.kind === 'text' || v.kind === 'plain') && raw !== 'T' && raw !== 'F' && isSecret(name, v.plain === undefined ? v.text : v.plain)) return { text: HIDDEN, kind: 'text' };
    if (v.kind === 'text') return { text: v.plain !== undefined && v.plain.length > Math.max(80, most) ? quote(v.plain.slice(0, Math.max(80, most))) + '…' : v.text, kind: 'text' };
    if (v.kind !== 'object') return { text: v.text, kind: v.kind === 'thing' ? 'plain' : v.kind };
    const x = this.p.objects.get(v.object);
    return x ? { text: this.object(x, e, most, 2), kind: 'plain', object: x } : { text: '…', kind: 'unknown' };
  }
  text(raw, e, name, most) { return this.value(raw, e, name, most).text; }

  /** A list, a dictionary or an object in one line: [1, 2, 3], {"a": 1}, Shop(name="Bio") */
  object(x, e, most = 60, deep = 2) {
    const { lang } = this;
    if (x.kind === 'other') return lang.other(x.type);
    if (x.kind === 'class') return lang.klass(x.type);
    if (x.kind === 'enum') return x.type.split('.').pop();
    if (x.kind === 'error') { const all = this.fields(x, e, 20), m = all.find(f => this.word(f.key) === 'message') || (this.lang.id === 'java' ? null : all[0]), t = m ? this.parse(this.word(m.val)) : null; return `${x.type}(${t && t.plain ? quote(short(t.plain, 60)) : ''})`; }
    const own = !BOXED.has(x.kind), size = own ? 0 : this.size(x, e), [open, close] = own ? lang.object(x.type) : lang.brackets(x.kind, x.type);
    if (!own && !size) return lang.empty(x.kind, x.type);
    if (own && deep > 0 && !x.order.length) return open + close;
    if (deep <= 0) return own ? `${open}…${close}` : `${open}${size === 1 ? '…' : `${size} things`}${close}`;
    const some = this.fields(x, e, 13), list = some.slice(0, 12), out = [];
    let long = open.length + close.length, left = own ? some.length > 12 : size > list.length;
    for (const f of list) {
      const raw = this.word(f.val), name = own ? this.word(f.key) : x.kind === 'dict' ? this.word(f.key) : '', key = x.kind === 'dict' ? this.parse(name) : null;
      const inner = own && raw[0] === 'k' ? null : this.value1(raw, e, own ? name : key ? key.plain || key.text : '', Math.max(12, most / 2), deep - 1);
      const t = inner === null ? `${name}()` : own ? lang.field(name, inner) : x.kind === 'dict' ? lang.entry(this.keyText(name, e), inner) : x.kind === 'set' ? this.keyText(this.word(f.key), e) : inner;
      if (out.length && long + t.length + 2 > most) { left = true; break; }
      out.push(t); long += t.length + 2;
    }
    const gone = own ? 0 : size - out.length;
    return open + out.join(', ') + (left && out.length ? (gone > 0 ? `, … ${gone} more` : ', …') : '') + close;
  }
  value1(raw, e, name, most, deep) {
    const v = this.parse(raw);
    if (v.kind === 'object') { const x = this.p.objects.get(v.object); return x ? this.object(x, e, most, deep) : '…'; }
    if (name && (v.kind === 'text' || v.kind === 'plain') && raw !== 'T' && raw !== 'F' && isSecret(name, v.plain === undefined ? v.text : v.plain)) return HIDDEN;
    return v.kind === 'text' && v.plain !== undefined && v.plain.length > 40 ? quote(v.plain.slice(0, 40)) + '…' : v.text;
  }
  keyText(raw, e) { const v = this.parse(raw); return v.kind === 'object' ? this.value1(raw, e, '', 30, 1) : v.text; }

  // ---------------------------------------------------------------- the content of an object at one moment

  size(x, e) { const s = this.p.sizeAt(x, e); return s ? s.val : 0; }
  /** The fields that are there after event e: [{ key, val, event, cause }]. For a list in the order of the places. */
  fields(x, e, most = 1e9, from = 0) {
    const { p } = this, out = [];
    if (LISTS.has(x.kind)) {
      const size = this.size(x, e);
      for (let i = from; i < Math.min(size, from + most); i++) { const key = p.key(String(i)), f = key === undefined ? null : p.fieldAt(x, key, e); if (f && f.val >= 0) out.push({ ...f, key }); }
      return out;
    }
    for (const key of x.order) { const f = p.fieldAt(x, key, e); if (f && f.val >= 0) { out.push({ ...f, key }); if (out.length >= most) break; } }
    return out;
  }
  field(x, name, e) { const key = this.p.key(name), f = key === undefined ? null : this.p.fieldAt(x, key, e); return f && f.val >= 0 ? { ...f, key } : null; }

  // ---------------------------------------------------------------- the screen at one step

  /** The calls that wait, the newest first, without modules that only load */
  open(n) { const out = []; for (let c = this.p.steps[n].call; c >= 0; c = this.p.calls[c].parent) out.push(this.p.calls[c]); return out; }

  make(n) {
    const { p } = this, from = p.steps[n].event, to = p.endOf(n), now = { from, to, n }, open = this.open(n), roots = [], frames = [], functions = open.filter(c => !c.module);
    functions.slice(0, 3).forEach((c, k) => frames.push(this.frame(c, k > 0, now, roots)));
    const module = p.modules.get(p.sites.get(open[0].site).file), g = module === undefined ? open.find(c => c.module) : p.calls[module];
    if (g) { const f = this.frame(g, functions.length > 0, now, roots); f.fn = ''; f.waiting = false; if (f.rows.length || f.arrays.length || !functions.length) frames.push(f); }
    return { frames, waiting: Math.max(0, functions.length - 3), things: this.things(roots, now) };
  }
  isNew(event, now) { return event >= now.from && event <= now.to; }

  frame(c, waiting, now, roots) {
    const { p, lang } = this, rows = [], arrays = [], e = now.to, ints = new Map();
    const list = [...c.vars.keys()].map(name => ({ name, at: p.varAt(c, name, e) })).filter(v => v.at && v.at.val >= 0);
    if (!waiting) for (const v of list) { const raw = this.word(v.at.val); if (raw[0] === 'i') ints.set(v.name, Number(raw.slice(1))); }
    for (const v of list) {
      const raw = this.word(v.at.val), x = this.objectOf(raw), addr = placeOfVar(c.id, p.tape.word(v.name)), isNew = this.isNew(v.at.event, now);
      if (raw[0] === 'k' || raw[0] === 'm') continue;
      if (x && x.kind === 'class') continue;
      if (/^__\w+__$/.test(v.name)) continue;
      if (x && BOXED.has(x.kind) && this.size(x, e)) {
        const same = arrays.find(a => a.object === x.id);
        if (same) { same.names.push(v.name); continue; }
        arrays.push(this.boxes(v.name, x, now, waiting ? null : ints, c, roots));
        continue;
      }
      const t = this.value(raw, e, v.name);
      if (x && x.kind === 'object') { roots.push({ object: x, tag: v.name, now: !waiting }); rows.push({ name: v.name, text: `→ ${lang.title(x.type)}`, kind: 'pointer', addr, size: 1, isNew, type: x.type }); continue; }
      rows.push({ name: v.name, text: t.text, kind: t.kind, addr, size: 1, isNew, type: lang.typeOf(raw, x) });
    }
    return { fn: c.fn, waiting, rows, arrays: arrays.map(a => ({ ...a, object: undefined })) };
  }

  /** A list as boxes. A dictionary, or a list of things that look the same, as a table. */
  boxes(name, x, now, ints, c, roots) {
    const e = now.to, count = this.size(x, e), marks = ints && LISTS.has(x.kind) ? this.marks(name, x, c, ints, count, e) : new Map(), hot = [...marks.keys()], from = hot.length && Math.min(...hot) >= BOXES ? Math.min(...hot) - 5 : 0;
    const known = new Map(this.fields(x, e, BOXES, from).map(f => [f.key, f])), cells = [], raws = [];
    const cell = (i, f, key) => {
      const raw = f ? this.word(f.val) : null, v = raw ? this.value(raw, e, x.kind === 'dict' ? this.parse(this.word(key)).plain || '' : name, 30) : { text: '…', kind: 'unknown' }, o = raw && this.objectOf(raw);
      raws.push(raw);
      if (o && o.kind === 'object') { roots.push({ object: o, tag: '', now: false }); }
      cells.push({ i, text: v.text, kind: v.kind, addr: placeOfField(x.id, key === undefined ? 0 : key), size: 1, isNew: !!f && this.isNew(f.event, now) && f.cause !== x.born, marks: marks.get(i) || [] });
    };
    const base = { names: [name], object: x.id, addr: placeOfField(x.id, 0), count, from };
    if (LISTS.has(x.kind)) {
      for (let i = from; i < Math.min(count, from + BOXES); i++) { const key = this.p.key(String(i)); cell(i, key === undefined ? null : known.get(key), key); }
      const fresh = this.isNew(x.born, now);
      if (fresh) for (const k of cells) k.isNew = true;
      return { ...base, cells, table: this.table(raws, now) };
    }
    const rows = [], set = x.kind === 'set';
    let i = 0;
    for (const f of known.values()) { cell(i++, f, f.key); const v = cells[cells.length - 1]; rows.push([{ text: this.keyText(this.word(f.key), e), kind: 'plain', isNew: v.isNew, addr: v.addr, size: 1 }, { text: v.text, kind: v.kind, isNew: v.isNew, addr: v.addr, size: 1 }]); }
    if (set) { cells.forEach((k, q) => { k.text = rows[q][0].text; k.kind = 'plain'; }); return { ...base, cells, table: null }; }
    return { ...base, cells, table: { columns: ['key', 'value'], more: 0, rows } };
  }
  // [[1, 2], [3, 4]] or [{"name": …}, {"name": …}] or a list of small objects
  table(raws, now) {
    const e = now.to, all = raws.map(r => r && this.objectOf(r));
    if (!all.length || all.some(x => !x || !['list', 'tuple', 'dict', 'object'].includes(x.kind)) || new Set(all.map(x => x.kind)).size > 1) return null;
    const kind = all[0].kind, lists = all.map(x => this.fields(x, e, 17)), columns = [];
    if (kind === 'list' || kind === 'tuple') { const n = Math.max(...all.map(x => this.size(x, e))); if (!n || n > 400) return null; for (let i = 0; i < Math.min(16, n); i++) columns.push(this.p.key(String(i))); columns.more = Math.max(0, n - 16); } else {
      for (const l of lists) for (const f of l) if (!columns.includes(f.key)) columns.push(f.key);
      if (!columns.length || columns.length > 6 || lists.some(l => l.length < columns.length - 1)) return null;
      if (kind === 'object' && lists.some(l => l.some(f => { const o = this.objectOf(this.word(f.val)); return o && o.kind === 'object'; }))) return null;       // these have arrows, so they are drawn as things
      columns.more = 0;
    }
    const rows = all.map((x, k) => { const by = new Map(lists[k].map(f => [f.key, f])); return columns.map(key => { const f = by.get(key), addr = placeOfField(x.id, key || 0); if (!f) return { text: '', kind: 'plain', isNew: false, addr, size: 1 }; const v = this.value(this.word(f.val), e, kind === 'list' || kind === 'tuple' ? '' : this.nameOfKey(kind, key), 24); return { text: v.text, kind: v.kind, isNew: this.isNew(f.event, now), addr, size: 1 }; }); });
    return { columns: columns.map(k => this.nameOfKey(kind, k)), more: columns.more, rows };
  }
  nameOfKey(kind, key) { const t = this.word(key) || ''; if (kind !== 'dict') return t; const v = this.parse(t); return v.plain || v.text || ''; }

  // "i", "j + 1": which places of the list does this function look at now?
  marks(name, x, c, ints, count, e) {
    const out = new Map(), { p } = this;
    for (const s of this.items(c.site)) {
      const of = p.sites.get(s.of), key = s.key ? p.sites.text(p.sites.get(s.key)) : '';
      if (!of || !/[A-Za-z_]/.test(key) || key.length > 14) continue;
      if (!(of.kind === 'name' && of.name === name)) { const at = p.lastAt(of.id, e + 1, c.id); if (at < 0 || p.raw(p.tape.val[at]) !== 'o' + x.id) continue; }
      const at = calculate(key, ints), i = at !== null && at < 0 ? at + count : at;
      if (i !== null && i >= 0 && i < count) { const l = out.get(i) || []; if (!l.includes(key)) l.push(key); out.set(i, l); }
    }
    return out;
  }
  items(fn) {                                                  // all places like a[…] in the text of this function
    this.itemsOf = this.itemsOf || new Map();
    if (!this.itemsOf.size) for (const s of this.p.sites.list) if (s && s.kind === 'item' && s.key) { const f = this.p.sites.functionOf(s.id); if (f) { if (!this.itemsOf.has(f.id)) this.itemsOf.set(f.id, []); this.itemsOf.get(f.id).push(s); } }
    return this.itemsOf.get(fn) || [];
  }

  // ---------------------------------------------------------------- objects and the arrows between them

  things(roots, now) {
    const { p, lang } = this, e = now.to, seen = new Map(), queue = [...roots];
    let more = 0;
    while (queue.length) {
      const { object: x, tag, now: named } = queue.shift(), old = seen.get(x.id);
      if (old) { if (tag && named && !old.tags.includes(tag)) old.tags.push(tag); continue; }
      if (seen.size >= THINGS) { more++; continue; }
      const t = { id: x.id, type: lang.title(x.type), title: '', name: '', tags: tag && named ? [tag] : [], gone: false, isNew: this.isNew(x.born, now), fields: [], links: [] };
      seen.set(x.id, t);
      const twin = this.linked(x.type);
      for (const f of this.fields(x, e, 40)) {
        const name = this.word(f.key), raw = this.word(f.val), o = this.objectOf(raw), at = { addr: placeOfField(x.id, f.key), size: 1, isNew: this.isNew(f.event, now) };
        if (o && o.kind === 'object') { t.links.push({ name, to: o.id, ...at }); queue.push({ object: o }); continue; }
        if (raw[0] === 'k') continue;
        if ((raw === 'n' || raw === 'U') && twin.has(name)) { t.links.push({ name, to: 0, ...at }); continue; }
        if (o && BOXED.has(o.kind) && o.kind !== 'set') {      // a list of objects, for example the children of a tree
          const inner = this.fields(o, e, 24).filter(g => { const y = this.objectOf(this.word(g.val)); return y && y.kind === 'object'; });
          for (const g of inner) { t.links.push({ name: `${name}[${o.kind === 'dict' ? this.keyText(this.word(g.key), e) : this.word(g.key)}]`, to: this.objectOf(this.word(g.val)).id, addr: placeOfField(o.id, g.key), size: 1, isNew: this.isNew(g.event, now) }); queue.push({ object: this.objectOf(this.word(g.val)) }); }
          if (inner.length && inner.length === this.size(o, e)) continue;
          at.isNew = at.isNew || this.changedIn(o, now);
        }
        const v = this.value(raw, e, name, 40);
        t.fields.push({ name, text: v.text, kind: v.kind, ...at });
      }
      const main = t.fields.find(f => f.kind === 'text' && f.text !== '""') || t.fields.find(f => f.kind === 'plain');
      t.title = main ? main.text.replace(/^"|"$/g, '') : t.type; t.main = main ? main.name : '';
    }
    void p;
    return { list: [...seen.values()].map(t => ({ ...t, links: t.links.map(l => ({ ...l, shown: seen.has(l.to) })) })), more };
  }
  changedIn(x, now) { const s = this.p.sizeAt(x, now.to); if (s && this.isNew(s.event, now)) return true; return this.fields(x, now.to, 40).some(f => this.isNew(f.event, now)); }
  // Fields that hold an object somewhere in the run: next, left, right. If they are None now, the picture shows an empty side.
  linked(type) {
    if (!this.twins) {
      this.twins = new Map();
      for (const x of this.p.objects.values()) if (x.kind === 'object') { let s = this.twins.get(x.type); if (!s) this.twins.set(x.type, s = new Set()); for (const [key, l] of x.fields) { const name = this.word(key); if (!s.has(name)) for (let i = 1; i < l.length; i += 3) if (l[i] >= 0 && this.word(l[i])[0] === 'o') { const o = this.objectOf(this.word(l[i])); if (o && o.kind === 'object') { s.add(name); break; } } } }
    }
    return this.twins.get(type) || new Set();
  }
}

module.exports = { Data, placeOfVar, placeOfField, placeFrom, short, quote, LISTS, BOXED, HIDDEN };
