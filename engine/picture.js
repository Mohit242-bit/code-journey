'use strict';
// The data at one step, ready to be drawn: variables, arrays as boxes, lists and trees with arrows.
// Everything is plain text and numbers. The viewer only draws.
const { variables, typeOf, sizeOf, nameOf, lengths, members, isChar } = require('./dwarf');
const { plain } = require('./values');
const { isSecret } = require('./secrets');
const { functionRange } = require('./syntax');
const { boxOf, itemOf, contents, textOf, isMap, hasTable, LISTS } = require('./plus');
const { KIND } = require('./recording');

const BOXES = 20, THINGS = 40;

class Picture {
  /** @param {import('./journey').Journey} j  @param {number} n  step  @param {boolean} [before]  true: the memory just before this step */
  constructor(j, n, before = false) {
    this.j = j; this.n = n;
    this.end = before ? j.steps[n].event - 1 : j.endOf(n);
    this.memory = j.memoryAt(this.end);
    this.changed = [];
    if (!before && j.calls[j.steps[n].call].plus) { const t = j.rec.thread[j.steps[n].event]; for (let e = j.steps[n].event; e <= this.end && this.changed.length < 4000; e++) if (j.rec.thread[e] === t && (j.rec.kind[e] === 2 || j.rec.kind[e] === 9)) this.changed.push([j.rec.addr[e], j.rec.length(e)]); }        // also what the functions of the library wrote
    else if (!before) for (const e of j.eventsOf(n)) if (j.rec.kind[e] === 2 || j.rec.kind[e] === 9) this.changed.push([j.rec.addr[e], j.rec.length(e)]);
    this.open = [];                                            // the calls that are open now, the newest first
    this.opened(j.steps[n].call, Infinity);
    this.stack = [...j.openElsewhere(this.end, this.open[0].thread), ...this.open.slice().reverse()];
  }
  // from[k]: the place in call k where it called the next one. Functions of the C++ library are left out.
  opened(id, most) {
    const { j } = this, all = this.open;
    this.from = [];
    for (let c = id, below = null; c >= 0 && all.length < most; below = j.calls[c], c = below.parent) if (j.calls[c].own || !j.isPlus(j.calls[c])) { all.push(j.calls[c]); this.from.push(below ? below.from : 0); }
    if (!all.length && id >= 0) { all.push(j.calls[id]); this.from.push(0); }
  }
  /** The memory at one event, seen from this call. For the values in the list of calls. */
  static atEvent(j, event, call) {
    const p = Object.create(Picture.prototype);
    p.j = j; p.n = -1; p.end = event; p.memory = j.memoryAt(event); p.changed = []; p.open = [];
    p.opened(call, 200);
    p.stack = [...j.openElsewhere(event), ...p.open.slice().reverse()];
    return p;
  }
  isNew(addr, size) { return this.changed.some(([a, n]) => a < addr + size && addr < a + n); }

  // ---------------------------------------------------------------- one value as a short text

  /** @returns {{text: string, kind: 'plain'|'null'|'unset'|'unknown'|'pointer'|'text', to?: number}} */
  value(addr, type, name = '', depth = 0) {
    const { memory: m } = this, size = sizeOf(type);
    if (!type) return { text: '?', kind: 'unknown' };
    if (type.tag === 'array') return this.list(addr, type, name, depth);
    if (type.tag === 'reference') { const b = m.read(addr, 8); return b ? this.value(Number(b.readBigUInt64LE(0)), typeOf(type), name, depth) : { text: m.notSet(addr, 8) ? 'not set yet' : '?', kind: m.notSet(addr, 8) ? 'unset' : 'unknown' }; }
    if (boxOf(type)) return this.container(addr, type, name, depth);
    if (type.tag === 'struct' || type.tag === 'union') return this.struct(addr, type, name, depth);
    if (m.notSet(addr, size)) return { text: 'not set yet', kind: 'unset' };
    if (isChar(type) && isSecret(name, '')) return { text: '• (hidden)', kind: 'plain' };
    const b = m.read(addr, size);
    if (!b) return { text: '?', kind: 'unknown' };
    const v = plain(b, type);
    if (v && typeof v === 'object') {
      if ('pointer' in v) return this.pointer(v.pointer, type, name);
      return { text: v.name || v.text, kind: 'plain' };
    }
    return { text: String(v), kind: 'plain' };
  }

  pointer(p, type, name) {
    if (!p) return { text: 'NULL', kind: 'null', to: 0 };
    const target = this.realClass(p, typeOf(type));
    if (isChar(target)) {
      const t = this.memory.text(p, 80), gone = this.goneBlock(p);
      if (gone) return { text: '→ memory that was given back', kind: 'null', to: p };
      if (t && isSecret(name, t.text)) return { text: '•••••• (hidden)', kind: 'text', to: p };
      if (t && (!t.open || t.text.length > 0)) return { text: quote(t.text, t.open), kind: 'text', to: p };
    }
    return { text: '→ ' + this.whatIsAt(p, target), kind: this.goneBlock(p) ? 'null' : 'pointer', to: p };
  }
  // std::string, vector, map and the others: shown by what is in them
  container(addr, type, name, depth) {
    const { memory: m } = this, box = boxOf(type), unset = { text: 'not set yet', kind: 'unset' }, unknown = { text: '?', kind: 'unknown' }, bad = m.notSet(addr, 8) ? unset : unknown;
    if (box === 'string' || box === 'view') {
      const t = textOf(m, addr, type);
      if (!t) return bad;
      return isSecret(name, t.text) ? { text: '•••••• (hidden)', kind: 'text' } : { text: quote(t.text, t.open), kind: 'text' };
    }
    if (box === 'bits') {
      const w = k => { const b = m.read(addr + 8 * k, 8); return b ? Number(b.readBigUInt64LE(0)) : null; }, a = w(0), b = w(2), c = m.read(addr + 24, 4);
      if (a === null || b === null || !c) return bad;
      const n = (b - a) * 8 + c.readUInt32LE(0), out = [];
      for (let i = 0; i < Math.min(n, 12); i++) { const x = m.read(a + (i >> 3), 1); out.push(x ? (x[0] >> (i & 7) & 1 ? 'true' : 'false') : '?'); }
      return { text: `[${out.join(', ')}${n > 12 ? ', …' : ''}]`, kind: 'plain' };
    }
    if (box === 'optional') { const t = itemOf(type), full = m.read(addr + sizeOf(t), 1); return !full ? bad : full[0] ? this.value(addr, t, name, depth) : { text: 'empty', kind: 'null' }; }
    if (box === 'atomic') return this.value(addr, itemOf(type), name, depth);
    if (box === 'iterator') return this.iterator(addr, type);
    if (box === 'function') { const b = m.read(addr + 16, 8); return !b ? bad : { text: b.readBigUInt64LE(0) ? 'a function' : 'empty', kind: b.readBigUInt64LE(0) ? 'plain' : 'null' }; }
    if (!LISTS.has(box)) return { text: `(${nameOf(type)})`, kind: 'plain' };
    const c = contents(m, addr, type, 6);
    if (c.count === null) return bad;
    if (depth > 2) return { text: `(${c.count} ${c.count === 1 ? 'value' : 'values'})`, kind: 'plain' };
    const one = i => this.value(i.addr, i.type, '', depth + 1).text.replace(/^not set yet$/, '–'), shown = c.items.slice(0, 5).map(i => (i.key ? `${this.value(i.key.addr, i.key.type, '', depth + 1).text}: ${one(i)}` : one(i)));
    if (!c.count) return { text: 'empty', kind: 'plain' };
    return { text: `${isMap(type) ? '{' : '['}${shown.join(', ')}${c.count > shown.length ? ', …' : ''}${isMap(type) ? '}' : ']'}`, kind: 'plain' };
  }
  iterator(addr, type) {                                       // it points to one thing in a container
    const b = this.memory.read(addr, 8), at = b ? Number(b.readBigUInt64LE(0)) : null, x = at === null ? null : this.pointsInto(addr, type);
    if (x) return x.item ? { text: `→ ${this.value((x.item.key || x.item).addr, (x.item.key || x.item).type, '', 2).text} (in ${x.name})`, kind: 'pointer' } : { text: `→ the end of ${x.name}`, kind: 'null' };
    if (at === null) return { text: this.memory.notSet(addr, 8) ? 'not set yet' : '?', kind: this.memory.notSet(addr, 8) ? 'unset' : 'unknown' };
    return { text: '→ …', kind: 'pointer' };
  }
  // The container and the thing in it that this iterator points to. No item: it stands at the end.
  pointsInto(addr, type) {
    const at = this.behind(addr, 0);
    if (!at && !/^_Node/.test(type.name)) return null;
    for (const c of this.containers()) {
      const all = contents(this.memory, c.addr, c.type, 1000), item = at && all.items.find(i => (i.node || i.addr) === at);
      if (item) return { name: c.name, item };
      if (at && (/^__normal/.test(type.name) ? all.count !== null && all.count * sizeOf(itemOf(c.type)) + all.from === at : c.addr <= at && at < c.addr + sizeOf(c.type))) return { name: c.name, item: null };
    }
    return null;
  }
  containers() {                                               // all containers that we can see from here
    if (!this.boxes_) { this.boxes_ = []; this.open.slice(0, 3).forEach((c, k) => { for (const v of this.varsOf(c, this.codeOf(k))) if (LISTS.has(boxOf(v.type))) this.boxes_.push(v); else if (v.type.tag === 'struct' && !boxOf(v.type)) for (const m of members(v.type)) if (LISTS.has(boxOf(typeOf(m)))) this.boxes_.push({ name: `${v.name}.${m.name}`, addr: v.addr + (m.offset || 0), type: typeOf(m) }); }); }
    return this.boxes_;
  }
  // A pointer to a Shape often points to a Circle. The object itself tells it.
  realClass(p, type) {
    if (!type || type.tag !== 'struct' || !hasTable(type)) return type;
    const b = this.memory.read(p, 8), at = b ? Number(b.readBigUInt64LE(0)) - this.j.rec.base : 0, name = at > 0 && this.j.elf.inside(at) ? this.j.elf.tableAt(at) : '';
    return (name && this.j.dwarf.classOf(name)) || type;
  }
  /** What is "it.name" or "v[2]" at this moment? { addr, type, size } or null */
  look(path, k = 0) {
    const parts = path.replace(/\s+|\w+::/g, '').match(/->|\.|\[[^[\]]*\]|\w+/g), c = this.open[k];
    if (!parts || !c) return null;
    const first = this.varsOf(c, this.codeOf(k)).find(v => v.name === parts[0]) || (parts[0] !== 'this' && this.globals().find(v => v.name === parts[0]));
    if (!first && parts[0] === 'this' && parts.length > 2) return this.look(parts.slice(2).join(''), k);
    if (!first) return null;
    let { addr, type } = first;
    for (let i = 1; i < parts.length; i++) {
      const part = parts[i], box = boxOf(type);
      if (part[0] === '[') {
        const at = calculate(part.slice(1, -1), this.ints());
        if (at === null || at < 0) return null;
        if (box === 'string') return null;
        if (box) { if (isMap(type) || !LISTS.has(box) || box === 'bits') return null; const all = contents(this.memory, addr, type, 1000); if (!all.items[at]) return null; ({ addr, type } = all.items[at]); continue; }
        if (type.tag === 'array' && lengths(type).length === 1) { type = typeOf(type); addr += at * sizeOf(type); continue; }
        if (type.tag === 'pointer') { const p = this.behind(addr, 0); type = typeOf(type); if (!p || !type) return null; addr = p + at * sizeOf(type); continue; }
        return null;
      }
      if (part === '->') {
        const x = box === 'iterator' ? this.pointsInto(addr, type) : null;
        if (x && !x.item) return null;
        if (x) { if (x.item.key) { if (parts[i + 1] === 'first' || parts[i + 1] === 'second') { ({ addr, type } = parts[i + 1] === 'first' ? x.item.key : x.item); i++; continue; } return null; } ({ addr, type } = x.item); } else if (type.tag === 'pointer') { addr = this.behind(addr, 0); type = this.realClass(addr, typeOf(type)); if (!addr) return null; } else return null;
      }
      const m = type && type.tag === 'struct' && !boxOf(type) ? members(type).find(x => x.name === parts[i + 1]) : null;
      if (!m || m.bitSize) return null;
      addr += m.offset || 0; type = typeOf(m); i++;
      if (type && type.tag === 'reference') { addr = this.behind(addr, 0); type = typeOf(type); if (!addr) return null; }
    }
    return type ? { addr, type, size: sizeOf(type) } : null;
  }
  goneBlock(p) { const b = this.j.blockAt(p, this.end + 1); return b && b.freed >= 0 && b.freed <= this.end ? b : null; }

  // "→ i", "→ list[2]", "→ item apple"
  whatIsAt(p, type) {
    const v = this.j.variableAt(p, this.stack);
    if (v) {
      const t = v.type, inside = p - v.addr, where = v.call && v.call !== this.open[0] ? ` (${v.call.fn})` : '';
      if (t && t.tag === 'array' && inside) return `${v.name}[${Math.floor(inside / sizeOf(typeOf(t)))}]${where}`;
      if (t && t.tag === 'struct' && inside) { const m = members(t).find(x => x.offset === inside); return v.name + (m ? '.' + m.name : '') + where; }
      return v.name + where;
    }
    if (this.goneBlock(p)) return 'memory that was given back';
    const b = this.j.blockAt(p, this.end + 1);
    if (b && type && type.tag === 'struct') return this.label(p, type);
    if (b) return this.open[0] && this.open[0].plus ? `${b.size} bytes of memory` : `${b.size} bytes from malloc`;
    const f = p - this.j.rec.base;
    if (f > 0 && this.j.elf.inside(f) && type && type.tag === 'function_type') { const u = this.j.dwarf.place(f + 1); return `${u.fn || this.j.elf.functionAt(f)}()`; }
    return '0x' + p.toString(16);
  }
  // A short name for a thing in memory: its first text, or its first number
  label(p, type) {
    if (this.memory.notSet(p, 1) && members(type).every(m => this.memory.notSet(p + (m.offset || 0), 1))) return 'a new ' + nameOf(type);
    for (const m of members(type)) { const t = typeOf(m), chars = t && (t.tag === 'array' ? isChar(typeOf(t)) : t.tag === 'pointer' && isChar(typeOf(t))); if (chars) { const v = this.value(p + (m.offset || 0), t, m.name, 2); if (v.kind === 'text' && v.text.length > 2) return v.text.replace(/^"|"…?$/g, ''); } }
    for (const m of members(type)) { const t = typeOf(m); if (t && (t.tag === 'base' || t.tag === 'enum')) { const v = this.value(p + (m.offset || 0), t, m.name, 2); if (v.kind === 'plain') return `${nameOf(type)} ${v.text}`; } }
    return nameOf(type);
  }

  list(addr, type, name, depth) {
    const item = typeOf(type), size = sizeOf(item), all = sizeOf(type), n = size ? Math.floor(all / size) : 0;
    if (isChar(item)) {
      if (this.memory.notSet(addr, 1)) return { text: 'not set yet', kind: 'unset' };
      const t = this.memory.text(addr, Math.min(all, 80));
      if (!t) return { text: '?', kind: 'unknown' };
      return isSecret(name, t.text) ? { text: '•••••• (hidden)', kind: 'text' } : { text: quote(t.text, t.open && all > 80), kind: 'text' };
    }
    if (depth > 2) return { text: `[${n}]`, kind: 'plain' };
    const dims = lengths(type);
    if (dims.length > 1 && dims[0]) {                          // a table: a list of rows
      const row = all / dims[0], rows = Array.from({ length: Math.min(dims[0], 3) }, (_, i) => this.row(addr + i * row, item, dims.slice(1).reduce((a, b) => a * b, 1), name).slice(0, 4).map(x => (x.kind === 'unset' ? '–' : x.text)));
      return { text: `[${rows.map(r => `[${r.join(', ')}${row / size > 4 ? ', …' : ''}]`).join(', ')}${dims[0] > 3 ? ', …' : ''}]`, kind: 'plain' };
    }
    const shown = Array.from({ length: Math.min(n, 5) }, (_, i) => this.value(addr + i * size, item, name, depth + 1));
    if (shown.length && shown.every(x => x.kind === 'unset')) return { text: 'not set yet', kind: 'unset' };
    return { text: `[${shown.map(x => (x.kind === 'unset' ? '–' : x.text)).join(', ')}${n > 5 ? ', …' : ''}]`, kind: 'plain' };
  }
  row(addr, item, count, name) { const size = sizeOf(item); return Array.from({ length: Math.min(count, 16) }, (_, i) => ({ name: String(i), addr: addr + i * size, size, isNew: this.isNew(addr + i * size, size), ...this.value(addr + i * size, item, name, 1) })); }
  struct(addr, type, name, depth) {
    if (depth > 2) return { text: `{${nameOf(type)}}`, kind: 'plain' };
    const f = this.fields(addr, type, depth + 1);
    if (f.length && f.every(x => x.kind === 'unset')) return { text: 'not set yet', kind: 'unset' };
    return { text: `{${f.slice(0, 5).map(x => `${x.name}: ${x.kind === 'unset' ? '–' : x.text}`).join(', ')}${f.length > 5 ? ', …' : ''}}`, kind: 'plain' };
  }
  fields(addr, type, depth = 0) {
    return members(type).map(m => {
      const t = typeOf(m), at = addr + (m.offset || 0);
      if (m.bitSize) return { name: m.name, addr: at, size: 1, isNew: false, ...this.bits(addr, m, t) };
      return { name: m.name || '(no name)', addr: at, size: sizeOf(t), type: t, isNew: this.isNew(at, sizeOf(t)), ...this.value(at, t, m.name || '', depth) };
    });
  }
  bits(addr, m, type) {
    const bit = m.bitOffset || 0, from = Math.floor(bit / 8), b = this.memory.read(addr + from, Math.ceil((bit % 8 + m.bitSize) / 8));
    if (!b) return { text: '?', kind: 'unknown' };
    let v = 0n;
    for (let i = b.length - 1; i >= 0; i--) v = v << 8n | BigInt(b[i]);
    v = v >> BigInt(bit % 8) & (1n << BigInt(m.bitSize)) - 1n;
    if (type && (type.encoding === 5 || type.encoding === 6)) v = BigInt.asIntN(m.bitSize, v);
    return { text: String(v), kind: 'plain' };
  }

  // ---------------------------------------------------------------- the whole picture

  /** Variables of call c that exist at this place in the code. */
  varsOf(c, code) {
    if (!c.die) return [];
    const { j } = this, seen = new Map();
    for (const v of variables(c.die)) {
      let addr = v.local ? c.frame && c.frame + v.die.frame : v.die.addr ? j.rec.base + v.die.addr : v.die.behind && c.frame ? this.behind(c.frame + v.die.behind.at, v.die.behind.plus) : 0, { type } = v;
      if (!addr || !type || !v.lives(code, 1)) continue;
      if (type.tag === 'reference') { const to = this.behind(addr, 0); if (!to) continue; addr = to; type = typeOf(type); if (!type) continue; }      // a reference is only another name for a variable
      seen.set(v.name, { name: v.name, addr, type, size: sizeOf(type), parameter: v.parameter });              // an inner variable hides an outer one with the same name
    }
    const self = seen.get('this');
    if (c.die.of && self && !boxOf(c.die.of)) {                // inside a function of a class: the parts of the object, with the names that stand in the code
      const at = this.behind(self.addr, 0);
      seen.delete('this');
      if (at) for (const m of members(c.die.of).slice(0, 12)) if (m.name && !m.bitSize && !seen.has(m.name) && typeOf(m)) { let t = typeOf(m), to = at + (m.offset || 0); if (t.tag === 'reference') { to = this.behind(to, 0); t = typeOf(t); if (!to || !t) continue; } seen.set(m.name, { name: m.name, addr: to, type: t, size: sizeOf(t), member: true }); }
    }
    return [...seen.values()];
  }
  behind(at, plus) { const b = this.memory.read(at, 8), p = b ? Number(b.readBigUInt64LE(0)) : 0; return p > 4096 ? p + plus : 0; }
  codeOf(k) {                                                  // where call number k of the open calls is now
    const { j } = this;
    if (k) return this.from[k] ? this.from[k] - j.rec.base - 1 : 0;
    if (this.n < 0) { let e = this.end; while (e > 0 && !(j.callOf[e] === this.open[0].id && j.places[j.rec.where[e]].line)) e--; return j.rec.codes[j.rec.where[e]] - j.rec.base - 1; }
    let e = j.endOf(this.n);          // also for the memory before the step: the same variables
    if (this.n >= 0 && j.rec.kind[j.steps[this.n].event] === KIND.ENTER) return j.rec.addr[j.steps[this.n].event] - j.rec.base - 1;          // the step only calls a function
    while (e > j.steps[this.n].event && !(j.stepOf[e] === this.n && j.callOf[e] === j.steps[this.n].call && j.places[j.rec.where[e]].line)) e--;
    return j.codeOfStep(this.n, e);
  }
  globals() {                                                  // only the global variables whose names stand in the function that we look at
    const { j } = this, c = this.open[0], body = functionText(c), out = [];
    if (!body) return out;
    const words = new Set(body.match(/[A-Za-z_]\w*/g)), mine = new Set(c.die ? variables(c.die).map(v => v.name) : []);
    for (const u of j.dwarf.units) if (u.globals) for (const g of u.globals) if (words.has(g.name) && !mine.has(g.name) && !out.some(x => x.name === g.name)) { const t = typeOf(g); if (t && g.up && (g.up.tag === 'unit' || g.up.tag === 'namespace' || g.home) && !g.artificial && (g.external || u === c.die.unit)) out.push({ name: g.name, addr: g.addr + j.rec.base, type: t, size: sizeOf(t) }); }
    return out;
  }

  make() {
    const frames = [], roots = [];
    this.open.slice(0, 3).forEach((c, k) => { if (c.own) frames.push(this.frame(c.fn, this.varsOf(c, this.codeOf(k)), k, roots)); });
    const globals = this.globals();
    if (globals.length) frames.push(this.frame('', globals, 0, roots));
    return { frames, waiting: Math.max(0, this.open.filter(c => c.own).length - 3), things: this.things(roots) };
  }
  frame(fn, vars, waiting, roots) {
    const rows = [], arrays = [], ints = this.ints();
    for (const v of vars) {
      const t = v.type;
      if (fn === 'main' && /^arg[cv]$/.test(v.name) && !this.isNew(v.addr, v.size)) continue;
      if (t.tag === 'array' && !isChar(typeOf(t)) && lengths(t).length) { arrays.push(this.boxes([v.name], v.addr, typeOf(t), lengths(t)[0], waiting ? null : ints, sizeOf(t) / (lengths(t)[0] || 1), t)); continue; }
      if (LISTS.has(boxOf(t)) && boxOf(t) !== 'bits') { const a = this.listBoxes(v, waiting ? null : ints); if (a) { arrays.push(a); continue; } }
      const x = this.value(v.addr, t, v.name);
      if (t.tag === 'pointer' && x.to) {
        const target = typeOf(t), room = this.roomAt(x.to, target);
        if (target && target.tag === 'struct') roots.push({ addr: x.to, type: target, tag: v.name, now: !waiting });
        if (room && room.count > 1 && target && target.tag !== 'struct' && !isChar(target)) {
          const known = arrays.find(a => a.addr === x.to);
          if (known) known.names.push(v.name); else arrays.push(this.boxes([v.name], x.to, target, room.count, waiting ? null : ints, sizeOf(target)));
          x.text = room.name ? `→ ${room.name}` : `→ ${room.count} places`;
        } else if (target && (target.tag === 'base' || target.tag === 'enum') && !isChar(target) && !this.goneBlock(x.to)) { const y = this.value(x.to, target); if (y.kind === 'plain') x.text += ` = ${y.text}`; }
      }
      if (t.tag === 'struct' && !boxOf(t)) for (const f of this.fields(v.addr, t)) if (f.kind === 'pointer' && f.type && f.type.tag === 'pointer' && f.to && typeOf(f.type) && typeOf(f.type).tag === 'struct') roots.push({ addr: f.to, type: typeOf(f.type), tag: `${v.name}.${f.name}`, now: !waiting });
      rows.push({ name: v.name, text: x.text, kind: x.kind, addr: v.addr, size: v.size, isNew: this.isNew(v.addr, v.size), type: nameOf(t) });
    }
    return { fn, waiting: waiting > 0, rows, arrays };
  }
  // A container as boxes, or as a table with keys and values
  listBoxes(v, ints) {
    const t = v.type, map = isMap(t), c = contents(this.memory, v.addr, t, BOXES), item = itemOf(t);
    if (!c.count || !c.items.length || !item) return null;
    if (c.from !== undefined && !map) return { ...this.boxes([v.name], c.from, item, c.count, ints, sizeOf(item)) };
    const cells = c.items.map((x, i) => ({ i, text: map ? '' : this.value(x.addr, x.type, '', 1).text, kind: 'plain', addr: x.addr, size: sizeOf(x.type), isNew: this.isNew(x.addr, sizeOf(x.type)), marks: [] })), one = x => ({ ...this.value(x.addr, x.type, '', 1), isNew: this.isNew(x.addr, sizeOf(x.type)), addr: x.addr, size: sizeOf(x.type) });
    return { names: [v.name], addr: v.addr, count: c.count, from: 0, cells, table: map ? { columns: ['key', 'value'], more: 0, rows: c.items.map(x => [one(x.key), one(x)]) } : null };
  }
  // A pointer to many things of the same kind: how many are there?
  roomAt(p, type) {
    const size = type ? sizeOf(type) : 0;
    if (!size || (type.tag !== 'base' && type.tag !== 'pointer' && type.tag !== 'enum')) return null;
    const v = this.j.variableAt(p, this.stack);
    if (v) return v.type && v.type.tag === 'array' ? { count: Math.floor((v.addr + v.size - p) / size), name: v.name } : null;
    const b = this.j.blockAt(p, this.end + 1);
    return b && !this.goneBlock(p) ? { count: Math.floor((b.addr + b.size - p) / size) } : null;
  }
  ints() {                                                     // the whole numbers of the function that we look at, for the marks "i" and "j + 1" on the boxes
    const out = new Map(), c = this.open[0];
    for (const v of this.varsOf(c, this.codeOf(0))) if (v.type.tag === 'base' && v.size >= 2 && v.size <= 8) { const x = this.value(v.addr, v.type); if (x.kind === 'plain' && /^-?\d+$/.test(x.text)) out.set(v.name, Number(x.text)); }
    return out;
  }
  boxes(names, addr, item, count, ints, size, whole) {
    const marks = {}, text = ints ? functionText(this.open[0]) : '';
    if (ints) for (const m of text.matchAll(/\b(\w+)\s*\[([^[\]]+)\]/g)) {
      const at = names.includes(m[1]) || this.pointsTo(m[1], addr) ? calculate(m[2], ints) : null;
      if (at !== null && at >= 0 && at < count && /[A-Za-z_]/.test(m[2])) { const l = marks[at] = marks[at] || []; if (!l.includes(m[2].trim())) l.push(m[2].trim()); }
    }
    const rowsOf = whole && whole.tag === 'array' && lengths(whole).length > 1 ? size / sizeOf(item) : 0, hot = Object.keys(marks).map(Number), from = hot.length && Math.min(...hot) >= BOXES ? Math.max(0, Math.min(...hot) - 5) : 0, cells = [];
    for (let i = from; i < Math.min(count, from + BOXES); i++) { const at = addr + i * size, v = rowsOf ? { text: '', kind: 'plain' } : this.value(at, item, names[0], 1); cells.push({ i, text: v.text, kind: v.kind, addr: at, size, isNew: this.isNew(at, size), marks: marks[i] || [] }); }
    let table = null;
    if (rowsOf) table = { columns: Array.from({ length: Math.min(rowsOf, 16) }, (_, i) => String(i)), more: Math.max(0, rowsOf - 16), rows: cells.map(c => this.row(c.addr, item, rowsOf, names[0])) };
    else if (item.tag === 'struct' && !boxOf(item) && members(item).length <= 6) table = { columns: members(item).map(m => m.name || ''), more: 0, rows: cells.map(c => this.fields(c.addr, item, 1).map(f => ({ text: f.text, kind: f.kind, isNew: f.isNew, addr: f.addr, size: f.size }))) };
    return { names, addr, count, from, cells, table };
  }
  pointsTo(name, addr) {
    const v = this.varsOf(this.open[0], this.codeOf(0)).find(x => x.name === name);
    if (!v || v.type.tag !== 'pointer') return false;
    const b = this.memory.read(v.addr, 8);
    return !!b && Number(b.readBigUInt64LE(0)) === addr;
  }

  // Lists, trees and other things from malloc, with the arrows between them
  things(roots) {
    const seen = new Map(), queue = roots.map(r => ({ ...r }));
    let more = 0;
    while (queue.length) {
      const { addr, type, tag, now } = queue.shift(), old = seen.get(addr);
      if (old) { if (tag && now && !old.tags.includes(tag)) old.tags.push(tag); continue; }
      const block = this.j.blockAt(addr, this.end + 1), v = block ? null : this.j.variableAt(addr, this.stack);
      if (!block && !v) continue;
      if (seen.size >= THINGS) { more++; continue; }
      const gone = !!this.goneBlock(addr), t = { id: addr, type: nameOf(type), title: '', name: v ? v.name : '', tags: tag && now ? [tag] : [], gone, isNew: this.isNew(addr, sizeOf(type)), fields: [], links: [] };
      seen.set(addr, t);
      for (const f of gone ? [] : this.fields(addr, type)) {
        const to = f.type && f.type.tag === 'pointer' ? typeOf(f.type) : null;
        if (to && to.tag === 'struct' && !boxOf(to)) { t.links.push({ name: f.name, to: f.kind === 'unset' ? -1 : f.to || 0, isNew: f.isNew, addr: f.addr, size: f.size }); if (f.to) queue.push({ addr: f.to, type: to }); } else if (f.type && f.type.tag === 'array' && typeOf(f.type) && typeOf(f.type).tag === 'pointer' && typeOf(typeOf(f.type)) && typeOf(typeOf(f.type)).tag === 'struct') {
          const inner = typeOf(typeOf(f.type)), n = Math.min(64, Math.floor(f.size / 8));
          for (let i = 0; i < n; i++) { const b = this.memory.read(f.addr + i * 8, 8), p = b ? Number(b.readBigUInt64LE(0)) : 0; if (p) { t.links.push({ name: `${f.name}[${i}]`, to: p, isNew: this.isNew(f.addr + i * 8, 8), addr: f.addr + i * 8, size: 8 }); queue.push({ addr: p, type: inner }); } }
        } else t.fields.push({ name: f.name, text: f.text, kind: f.kind, isNew: f.isNew, addr: f.addr, size: f.size });
      }
      const main = t.fields.find(f => f.kind === 'text') || t.fields.find(f => f.kind === 'plain');
      t.title = gone ? 'given back' : main ? main.text.replace(/^"|"$/g, '') : t.type;
      t.main = main ? main.name : '';
    }
    return { list: [...seen.values()].map(t => ({ ...t, links: t.links.map(l => ({ ...l, shown: seen.has(l.to) })) })), more };
  }
}

const quote = (t, open) => `"${t.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r')}"${open ? '…' : ''}`;

// The text of a function, without comments
function functionText(call) {
  if (!call || !call.file || !call.die) return '';
  if (call.die.text === undefined) call.die.text = functionRange(call.file, call.line).text;
  return call.die.text;
}
// "i", "j + 1", "n - 1 - i" -> a number, or null
function calculate(text, ints) {
  let sum = 0, sign = 1, ready = false;
  for (const t of text.match(/[A-Za-z_]\w*|\d+|[-+]|\S/g) || []) {
    if (t === '+' || t === '-') { if (!ready) return null; sign = t === '-' ? -1 : 1; ready = false; continue; }
    const v = /^\d+$/.test(t) ? Number(t) : ints.get(t);
    if (v === undefined || ready) return null;
    sum += sign * v; ready = true;
  }
  return ready ? sum : null;
}

module.exports = { Picture, functionText, calculate, quote };
