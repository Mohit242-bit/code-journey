'use strict';
// The data at one step, ready to be drawn: variables, arrays as boxes, lists and trees with arrows.
// Everything is plain text and numbers. The viewer only draws.
const { variables, typeOf, sizeOf, nameOf, lengths, members, isChar } = require('./dwarf');
const { plain } = require('./values');
const { isSecret } = require('./secrets');
const { functionRange } = require('./syntax');

const BOXES = 20, THINGS = 40;

class Picture {
  /** @param {import('./journey').Journey} j  @param {number} n  step  @param {boolean} [before]  true: the memory just before this step */
  constructor(j, n, before = false) {
    this.j = j; this.n = n;
    this.end = before ? j.steps[n].event - 1 : j.endOf(n);
    this.memory = j.memoryAt(this.end);
    this.changed = [];
    if (!before) for (const e of j.eventsOf(n)) if (j.rec.kind[e] === 2 || j.rec.kind[e] === 9) this.changed.push([j.rec.addr[e], j.rec.length(e)]);
    this.open = [];                                            // the calls that are open now, the newest first
    for (let c = j.steps[n].call; c >= 0; c = j.calls[c].parent) this.open.push(j.calls[c]);
    this.stack = [...j.openElsewhere(this.end, this.open[0].thread), ...this.open.slice().reverse()];
  }
  /** The memory at one event, seen from this call. For the values in the list of calls. */
  static atEvent(j, event, call) {
    const p = Object.create(Picture.prototype);
    p.j = j; p.n = -1; p.end = event; p.memory = j.memoryAt(event); p.changed = []; p.open = [];
    for (let c = call; c >= 0 && p.open.length < 200; c = j.calls[c].parent) p.open.push(j.calls[c]);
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
    if (type.tag === 'struct' || type.tag === 'union' || type.tag === 'class') return this.struct(addr, type, name, depth);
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
    const target = typeOf(type);
    if (isChar(target)) {
      const t = this.memory.text(p, 80), gone = this.goneBlock(p);
      if (gone) return { text: '→ memory that was given back', kind: 'null', to: p };
      if (t && isSecret(name, t.text)) return { text: '•••••• (hidden)', kind: 'text', to: p };
      if (t && (!t.open || t.text.length > 0)) return { text: quote(t.text, t.open), kind: 'text', to: p };
    }
    return { text: '→ ' + this.whatIsAt(p, target), kind: this.goneBlock(p) ? 'null' : 'pointer', to: p };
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
    if (b) return `${b.size} bytes from malloc`;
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
      const addr = v.local ? c.frame && c.frame + v.die.frame : v.die.addr ? j.rec.base + v.die.addr : 0;
      if (!addr || !v.type || code < v.low - 1 || code > v.high) continue;
      seen.set(v.name, { name: v.name, addr, type: v.type, size: sizeOf(v.type), parameter: v.parameter });              // an inner variable hides an outer one with the same name
    }
    return [...seen.values()];
  }
  codeOf(k) {                                                  // where call number k of the open calls is now
    const { j } = this;
    if (k) return this.open[k - 1].from ? this.open[k - 1].from - j.rec.base - 1 : 0;
    let e = this.end;
    if (j.rec.kind[j.steps[this.n].event] === 4) return j.rec.addr[j.steps[this.n].event] - j.rec.base - 1;          // the step only calls a function
    while (e > j.steps[this.n].event && !(j.stepOf[e] === this.n && j.places[j.rec.where[e]].line)) e--;
    return j.rec.codes[j.rec.where[e]] - j.rec.base - 1;
  }
  globals() {                                                  // only the global variables whose names stand in the function that we look at
    const { j } = this, c = this.open[0], body = functionText(c), out = [];
    if (!body) return out;
    const words = new Set(body.match(/[A-Za-z_]\w*/g)), mine = new Set(c.die ? variables(c.die).map(v => v.name) : []);
    for (const u of j.dwarf.units) if (u.globals) for (const g of u.globals) if (words.has(g.name) && !mine.has(g.name) && !out.some(x => x.name === g.name)) { const t = typeOf(g); if (t && g.up && g.up.tag === 'unit' && (g.external || u === c.die.unit)) out.push({ name: g.name, addr: g.addr + j.rec.base, type: t, size: sizeOf(t) }); }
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
      if (t.tag === 'struct') for (const f of this.fields(v.addr, t)) if (f.kind === 'pointer' && f.type && f.type.tag === 'pointer' && f.to && typeOf(f.type) && typeOf(f.type).tag === 'struct') roots.push({ addr: f.to, type: typeOf(f.type), tag: `${v.name}.${f.name}`, now: !waiting });
      rows.push({ name: v.name, text: x.text, kind: x.kind, addr: v.addr, size: v.size, isNew: this.isNew(v.addr, v.size), type: nameOf(t) });
    }
    return { fn, waiting: waiting > 0, rows, arrays };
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
    else if (item.tag === 'struct' && members(item).length <= 6) table = { columns: members(item).map(m => m.name || ''), more: 0, rows: cells.map(c => this.fields(c.addr, item, 1).map(f => ({ text: f.text, kind: f.kind, isNew: f.isNew, addr: f.addr, size: f.size }))) };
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
        if (to && to.tag === 'struct') { t.links.push({ name: f.name, to: f.kind === 'unset' ? -1 : f.to || 0, isNew: f.isNew, addr: f.addr, size: f.size }); if (f.to) queue.push({ addr: f.to, type: to }); } else if (f.type && f.type.tag === 'array' && typeOf(f.type) && typeOf(f.type).tag === 'pointer' && typeOf(typeOf(f.type)) && typeOf(typeOf(f.type)).tag === 'struct') {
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
