'use strict';
// Reads the compiler's notes in a program (DWARF version 4, made by clang with -gdwarf-4):
// which address belongs to which line, and the names and types of all variables.
// Only the source files that really ran are read, so a very big program is no problem.
const path = require('path');
const { text } = require('./elf');

const TAG = {
  0x01: 'array', 0x02: 'struct', 0x04: 'enum', 0x05: 'parameter', 0x0b: 'block', 0x0d: 'member', 0x0f: 'pointer', 0x10: 'reference', 0x11: 'unit',
  0x13: 'struct', 0x15: 'function_type', 0x16: 'typedef', 0x17: 'union', 0x1c: 'base_class', 0x1d: 'inlined', 0x1f: 'member_pointer', 0x21: 'range', 0x24: 'base', 0x26: 'const', 0x28: 'enumerator',
  0x2e: 'function', 0x2f: 'type_argument', 0x30: 'value_argument', 0x34: 'variable', 0x35: 'volatile', 0x37: 'restrict', 0x39: 'namespace', 0x42: 'reference', 0x47: 'atomic',
};
const ATTR = {
  0x02: 'location', 0x03: 'name', 0x0b: 'size', 0x0d: 'bitSize', 0x10: 'lines', 0x11: 'low', 0x12: 'high', 0x1b: 'dir', 0x1c: 'value', 0x22: 'upper', 0x31: 'origin', 0x34: 'artificial',
  0x37: 'count', 0x38: 'offset', 0x3b: 'line', 0x3c: 'declaration', 0x3e: 'encoding', 0x3f: 'external', 0x47: 'specification', 0x49: 'type', 0x55: 'ranges', 0x6b: 'bitOffset', 0x4c: 'virtual',
};
const WRAPPERS = new Set(['typedef', 'const', 'volatile', 'restrict', 'atomic']);

class Reader {
  constructor(b, at = 0) { this.b = b; this.at = at; }
  u8() { return this.b[this.at++]; }
  u16() { const v = this.b.readUInt16LE(this.at); this.at += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.at); this.at += 4; return v; }
  u64() { const v = Number(this.b.readBigUInt64LE(this.at)); this.at += 8; return v; }
  uleb() { let v = 0, f = 1, c; do { c = this.b[this.at++]; v += (c & 127) * f; f *= 128; } while (c & 128); return v; }
  sleb() { let v = 0, f = 1, c; do { c = this.b[this.at++]; v += (c & 127) * f; f *= 128; } while (c & 128); return c & 64 ? v - f : v; }
  str() { const s = text(this.b, this.at); this.at += Buffer.byteLength(s) + 1; return s; }
  skip(n) { const p = this.at; this.at += n; return this.b.subarray(p, this.at); }
}

class Dwarf {
  constructor(elf) { this.units = []; this.add(elf, 0); }

  /** Adds the notes of one file. shift: this number is added to all its addresses, so that a program and its libraries can live in one list. */
  add(elf, shift) {
    const part = { info: elf.section('.debug_info'), abbrev: elf.section('.debug_abbrev'), strings: elf.section('.debug_str'), lineData: elf.section('.debug_line'), rangeData: elf.section('.debug_ranges'), abbrevs: new Map(), shift };
    this.index = null;
    for (let at = 0; at + 11 < part.info.length;) {
      const r = new Reader(part.info, at), length = r.u32(), version = r.u16();
      if (version === 4) {
        const table = r.u32(); r.u8();
        const unit = { part, start: at, end: at + 4 + length, table, first: r.at, dies: null, rows: null };
        unit.die = this.die(new Reader(part.info, r.at), unit);
        unit.spans = this.spans(unit.die, part);
        this.units.push(unit);
      }
      at += 4 + length;
    }
  }

  abbreviations({ part, table }) {
    let t = part.abbrevs.get(table);
    if (t) return t;
    part.abbrevs.set(table, t = []);
    const r = new Reader(part.abbrev, table);
    for (let code; (code = r.uleb());) {
      const a = t[code] = { tag: TAG[r.uleb()] || 'other', kids: r.u8(), attrs: [] };
      for (;;) { const name = r.uleb(), form = r.uleb(); if (!name && !form) break; a.attrs.push([ATTR[name], form]); }
    }
    return t;
  }

  value(r, form, unit) {
    switch (form) {
      case 0x01: return r.u64() + unit.part.shift;                                              // address
      case 0x08: return r.str();
      case 0x0e: return text(unit.part.strings, r.u32());
      case 0x0b: case 0x0c: case 0x11: { const v = r.u8(); return form === 0x11 ? unit.start + v : v; }
      case 0x05: case 0x12: { const v = r.u16(); return form === 0x12 ? unit.start + v : v; }
      case 0x06: case 0x17: return r.u32();
      case 0x13: return unit.start + r.u32();
      case 0x10: return r.u32();
      case 0x07: case 0x20: return r.u64();
      case 0x14: return unit.start + r.u64();
      case 0x0d: return r.sleb();
      case 0x0f: return r.uleb();
      case 0x15: return unit.start + r.uleb();
      case 0x18: case 0x09: return r.skip(r.uleb());
      case 0x0a: return r.skip(r.u8());
      case 0x03: return r.skip(r.u16());
      case 0x04: return r.skip(r.u32());
      case 0x19: return true;
      case 0x16: return this.value(r, r.uleb(), unit);
      default: throw new Error(`unknown DWARF form ${form}`);
    }
  }

  die(r, unit) {
    const off = r.at, code = r.uleb();
    if (!code) return null;
    const a = this.abbreviations(unit)[code], d = { off, tag: a.tag, hasKids: a.kids, kids: [], up: null };
    for (const [name, form] of a.attrs) {
      const v = this.value(r, form, unit);
      if (name) d[name] = v;
      if (name === 'high') d.highIsLength = form !== 0x01;
    }
    if (d.high !== undefined && d.highIsLength) d.high += d.low;
    return d;
  }

  spans(d, part) {
    if (d.high !== undefined) return [[d.low, d.high]];
    const out = [];
    if (d.ranges === undefined) return out;
    const r = new Reader(part.rangeData, d.ranges);
    for (let base = d.low === undefined ? part.shift : d.low; ;) {
      const a = r.b.readBigUInt64LE(r.at), b = r.b.readBigUInt64LE(r.at + 8);
      r.at += 16;
      if (!a && !b) return out;
      if (a === 0xffffffffffffffffn) base = Number(b) + part.shift; else out.push([base + Number(a), base + Number(b)]);
    }
  }

  // All names and types of one source file.
  load(unit) {
    if (unit.dies) return unit;
    unit.dies = new Map(); unit.functions = []; unit.globals = []; unit.inlined = []; unit.classes = new Map();
    const r = new Reader(unit.part.info, unit.first), stack = [];
    while (r.at < unit.end) {
      const d = this.die(r, unit);
      if (!d) { stack.pop(); if (!stack.length) break; continue; }
      d.unit = unit;
      unit.dies.set(d.off, d);
      const up = stack[stack.length - 1];
      if (up) { d.up = up; up.kids.push(d); }
      // C++: a function of a class is announced in the class and written somewhere else. The name stands at the first place.
      for (let k = 0, from = d; k < 3 && (from.specification !== undefined || from.origin !== undefined); k++) {
        from = unit.dies.get(from.specification !== undefined ? from.specification : from.origin);
        if (!from) break;
        for (const x of ['name', 'type', 'artificial', 'line']) if (d[x] === undefined && from[x] !== undefined) d[x] = from[x];
        d.home = from.up;
      }
      if (d.tag === 'function' && d.high !== undefined) { const c = d.home || d.up; if (c && c.tag === 'struct' && !c.name && d.name === 'operator()') { d.of = c; d.lambda = true; d.name = `lambda (line ${d.line})`; } else if (c && c.tag === 'struct' && c.name && d.name) { d.of = c; d.short = d.name; d.name = `${c.name.replace(/<.*/, '')}::${d.name}`; } unit.functions.push(d); }
      if (d.tag === 'member' && d.artificial && up && /^_vptr/.test(d.name || '')) up.hasVirtual = true;
      if (d.tag === 'struct' && d.name && d.size && !d.declaration) { const l = unit.classes.get(d.name); if (l) l.push(d); else unit.classes.set(d.name, [d]); }
      if (d.tag === 'block') d.spans = this.spans(d, unit.part);
      if (d.tag === 'inlined') for (const [a, b] of this.spans(d, unit.part)) unit.inlined.push([a, b, d]);
      if (d.tag === 'variable' && d.name && d.location && d.location[0] === 0x03) { d.addr = new Reader(d.location, 1).u64() + unit.part.shift; unit.globals.push(d); }
      if (d.tag === 'variable' || d.tag === 'parameter') if (d.location && d.location[0] === 0x91) { 
        const p = new Reader(d.location, 1);
        d.frame = p.sleb();
        if (p.at < d.location.length) { const at = d.frame; d.frame = undefined; if (d.location[p.at++] === 0x06) { const plus = p.at < d.location.length && d.location[p.at++] === 0x23 ? p.uleb() : 0; if (p.at === d.location.length) d.behind = { at, plus }; } }      // auto [a, b] = pair: the variable lies behind a pointer
      }
      if (d.hasKids) stack.push(d);
    }
    unit.functions.sort((a, b) => a.low - b.low); unit.inlined.sort((a, b) => a[0] - b[0]);
    return unit;
  }

  unitAt(addr) {
    if (!this.index) {
      this.index = [];
      for (const u of this.units) for (const [a, b] of u.spans) this.index.push([a, b, u]);
      this.index.sort((x, y) => x[0] - y[0]);
    }
    const x = last(this.index, addr, e => e[0]);
    return x && addr < x[1] ? x[2] : null;
  }

  // The address table: rows of [address, file, line, column], sorted.
  rows(unit) {
    if (unit.rows) return unit.rows;
    const r = new Reader(unit.part.lineData, unit.die.lines), end = r.u32() + unit.die.lines + 4, version = r.u16(), start = r.u32() + r.at, rows = unit.rows = [];
    if (version !== 4) return rows;
    const min = r.u8(); r.u8(); const isStatement = r.u8(); void isStatement;
    const base = r.b.readInt8(r.at++), range = r.u8(), first = r.u8(), args = [0];
    for (let i = 1; i < first; i++) args.push(r.u8());
    const dirs = [unit.die.dir || ''], files = [null];
    for (let s; (s = r.str());) dirs.push(path.resolve(dirs[0], s));
    for (let s; (s = r.str());) { const d = r.uleb(); r.uleb(); r.uleb(); files.push(path.resolve(dirs[d], s)); }
    r.at = start;
    let addr = 0, file = 1, line = 1, col = 0;
    const row = l => rows.push([addr, files[file], l, col]);
    while (r.at < end) {
      const op = r.u8();
      if (op >= first) { addr += Math.floor((op - first) / range) * min; line += base + (op - first) % range; row(line); continue; }
      switch (op) {
        case 0: { const n = r.uleb(), next = r.at + n, sub = r.u8(); if (sub === 1) { row(0); addr = 0; file = 1; line = 1; col = 0; } else if (sub === 2) addr = r.u64() + unit.part.shift; r.at = next; break; }
        case 1: row(line); break;
        case 2: addr += r.uleb() * min; break;
        case 3: line += r.sleb(); break;
        case 4: file = r.uleb(); break;
        case 5: col = r.uleb(); break;
        case 8: addr += Math.floor((255 - first) / range) * min; break;
        case 9: addr += r.u16(); break;
        default: for (let i = 0; i < args[op]; i++) r.uleb();
      }
    }
    rows.forEach((x, i) => { x.push(i); });
    rows.sort((x, y) => x[0] - y[0] || x[4] - y[4]);
    return rows;
  }

  // The class with this name in the way of the linker: "6Circle" or "N4shop6CircleE"
  classOf(linked) {
    this.linked = this.linked || new Map();
    if (!this.linked.has(linked)) {
      const parts = [], t = linked.replace(/^N(.*)E$/, '$1');
      for (let p = 0; p < t.length;) { const m = /^\d+/.exec(t.slice(p)); if (!m) { parts.length = 0; break; } p += m[0].length; parts.push(t.substr(p, +m[0])); p += +m[0]; }
      let found = null;
      if (parts.length) for (const u of this.units) if (u.classes) { found = (u.classes.get(parts[parts.length - 1]) || []).find(c => { let k = parts.length - 2; for (let x = c.up; x && k >= 0; x = x.up) if (x.name === parts[k]) k--; return k < 0; }); if (found) break; }
      this.linked.set(linked, found || null);
    }
    return this.linked.get(linked);
  }

  rowAt(unit, addr) { return last(this.rows(unit), addr, e => e[0]); }

  // Is this address inside a function that the compiler copied into its caller?
  isInlined(addr) {
    const u = this.unitAt(addr);
    if (!u) return false;
    const l = this.load(u).inlined;
    let lo = 0, hi = l.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (l[m][0] <= addr) lo = m + 1; else hi = m; }
    for (let q = lo - 1, k = 0; q >= 0 && k < 40; q--, k++) if (addr < l[q][1]) return true;
    return false;
  }

  // Address -> { fn, file, line, col, die }. Unknown places give line 0.
  place(addr) {
    const u = this.unitAt(addr);
    if (!u) return { fn: '', file: '', line: 0, col: 0, die: null };
    this.load(u);
    const row = last(this.rows(u), addr, e => e[0]), f = last(u.functions, addr, e => e.low);
    return { fn: f && addr < f.high ? f.name : '', file: row ? row[1] : '', line: row ? row[2] : 0, col: row ? row[3] : 0, die: f && addr < f.high ? f : null };
  }
}

function last(list, x, key) {                                  // the last entry with key <= x
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (key(list[m]) <= x) lo = m + 1; else hi = m; }
  return lo ? list[lo - 1] : null;
}

// ---------------------------------------------------------------- questions about types

function typeOf(d) {                                           // the type of a variable, without typedef and const
  if (!d || d.type === undefined) return null;
  let t = d.unit.dies.get(d.type);
  while (t && WRAPPERS.has(t.tag)) t = t.type === undefined ? null : t.unit.dies.get(t.type);
  return t && t.tag === 'struct' && SMART.test(t.name || '') ? smart(t) : t || null;
}
// unique_ptr<Node> and shared_ptr<Node> are pointers for people too. The address stands at their beginning.
const SMART = /^(unique|shared|weak)_ptr</;
function smart(t) {
  if (t.pointer === undefined) { const a = t.kids.find(k => k.tag === 'type_argument'); t.pointer = a && a.type !== undefined ? { tag: 'pointer', type: a.type, unit: t.unit, kids: [], size: t.size, smart: t.name.split('<')[0] } : null; }
  return t.pointer || t;
}
/** What stands in < > after the name of a type: vector<int> -> [int] */
const typeArguments = t => t.kids.filter(k => k.tag === 'type_argument').map(typeOf);
function lengths(t) { return t.kids.filter(k => k.tag === 'range').map(k => k.count !== undefined ? k.count : k.upper !== undefined && typeof k.upper === 'number' ? k.upper + 1 : 0); }
function sizeOf(t) {
  if (!t) return 1;
  if (t.tag === 'pointer') return t.size || 8;
  if (t.tag === 'reference') return 8;
  if (t.tag === 'array') return lengths(t).reduce((a, b) => a * b, 1) * sizeOf(typeOf(t));
  return t.size || 1;
}
function nameOf(t) {
  if (!t) return 'void';
  if (t.tag === 'pointer') return t.smart ? `${t.smart}<${nameOf(typeOf(t))}>` : nameOf(typeOf(t)) + ' *';
  if (t.tag === 'reference') return nameOf(typeOf(t)) + ' &';
  const plus = t.tag === 'struct' && t.name && t.name.includes('<') ? require('./plus') : null;
  return plus && plus.inStd(t) ? plus.shortName(t) : t.name || t.tag;
}
/** The parts of a struct or class, also those that it got from its base classes. */
function members(t) {
  if (t.parts) return t.parts;
  const out = [];
  for (const k of t.kids) {
    if (k.tag === 'base_class') { const b = typeOf(k); if (b && b.kids) for (const m of members(b)) out.push({ ...m, offset: (m.offset || 0) + (typeof k.offset === 'number' ? k.offset : 0) }); } else if (k.tag === 'member' && !k.artificial && !k.external) out.push(k);
  }
  return t.parts = out;
}
const isChar = t => !!t && t.tag === 'base' && t.size === 1 && (t.encoding === 6 || t.encoding === 8);
const isFloat = t => !!t && t.tag === 'base' && t.encoding === 4;
const isSigned = t => !!t && (t.encoding === 5 || t.encoding === 6 || t.encoding === 0x0d);

// Parameters and local variables of a function, each with the part of the code where it exists.
// Does this variable exist at this place in the code? The code of one { } can lie in many pieces.
function lives(code, before = 0) { return this.spans.some(([a, b]) => code >= a - before && code <= b); }
function variables(fn) {
  if (fn.vars) return fn.vars;
  const out = [];
  const walk = (d, spans) => {
    for (const k of d.kids) {
      if ((k.tag === 'parameter' || k.tag === 'variable') && k.name && !(k.artificial && k.name !== 'this')) out.push({ name: k.name, die: k, type: typeOf(k), parameter: k.tag === 'parameter', local: k.frame !== undefined, low: spans[0][0], high: spans[spans.length - 1][1], spans, lives });
      else if (k.tag === 'block') walk(k, k.spans && k.spans.length ? k.spans : spans);
    }
  };
  walk(fn, [[fn.low, fn.high]]);
  return fn.vars = out;
}

/** The type at a place inside a bigger type: point.x inside a struct, list[2] inside an array */
function typeInside(type, offset, size) {
  for (let k = 0; type && k < 12; k++) {
    if (sizeOf(type) === size && offset === 0 && type.tag !== 'struct' && type.tag !== 'array') return type;
    if (type.tag === 'array') { const item = typeOf(type), s = sizeOf(item); if (!s) return null; offset %= s; type = item; } else if (type.tag === 'struct') { const m = members(type).find(x => !x.bitSize && offset >= (x.offset || 0) && offset < (x.offset || 0) + sizeOf(typeOf(x))); if (!m) return null; offset -= m.offset || 0; type = typeOf(m); } else return null;
  }
  return null;
}

module.exports = { typeInside, Dwarf, Reader, typeArguments, typeOf, sizeOf, nameOf, lengths, members, isChar, isFloat, isSigned, variables, last };
