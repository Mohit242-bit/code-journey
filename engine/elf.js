'use strict';
// Reads a Linux program file (ELF, 64 bit): its sections, and the names of its functions.
const fs = require('fs');

class Elf {
  constructor(path) {
    const b = this.bytes = fs.readFileSync(path);
    if (b.length < 64 || b.readUInt32BE(0) !== 0x7f454c46 || b[4] !== 2 || b[5] !== 1) throw new Error(`${path} is not a 64-bit Linux program`);
    this.sections = new Map();
    const at = Number(b.readBigUInt64LE(40)), size = b.readUInt16LE(58), count = b.readUInt16LE(60), names = b.readUInt16LE(62);
    const list = [];
    for (let i = 0; i < count; i++) {
      const p = at + i * size;
      list.push({ name: b.readUInt32LE(p), type: b.readUInt32LE(p + 4), addr: Number(b.readBigUInt64LE(p + 16)), offset: Number(b.readBigUInt64LE(p + 24)), size: Number(b.readBigUInt64LE(p + 32)), link: b.readUInt32LE(p + 40) });
    }
    for (const s of list) this.sections.set(text(b, list[names].offset + s.name), s);
    this.list = list;

    // the part of memory that belongs to the program file itself
    const parts = Number(b.readBigUInt64LE(32)), partSize = b.readUInt16LE(54), partCount = b.readUInt16LE(56);
    this.end = 0; this.start = Infinity; this.fixed = []; this.fixedPlace = b.readUInt16LE(16) === 2;      // fixedPlace: the program is always at the same address (-no-pie)
    this.others = [];                                          // libraries of the project: [{elf, shift, from}]
    // fixed: parts that the program can only read. Their content is always as in the file
    for (let i = 0; i < partCount; i++) {
      const p = parts + i * partSize;
      if (b.readUInt32LE(p) === 1 && !(b.readUInt32LE(p + 4) & 3)) this.fixed.push({ bytes: b, addr: Number(b.readBigUInt64LE(p + 16)), offset: Number(b.readBigUInt64LE(p + 8)), size: Number(b.readBigUInt64LE(p + 32)) });
      if (b.readUInt32LE(p) === 1) this.start = Math.min(this.start, Number(b.readBigUInt64LE(p + 16)));
      if (b.readUInt32LE(p) === 1) this.end = Math.max(this.end, Number(b.readBigUInt64LE(p + 16)) + Number(b.readBigUInt64LE(p + 40)));
    }
  }

  /** Puts a library into the same address space. shift: how far it lies behind the program. from: where the file was during the run. */
  add(elf, shift, from) {
    this.others.push({ elf, shift, from });
    this.fixed.push(...elf.fixed.map(f => ({ ...f, addr: f.addr + shift })));
  }
  inside(addr) { return (addr >= 0 && addr < this.end) || this.others.some(o => addr >= o.shift + o.elf.start && addr < o.shift + o.elf.end); }
  // The checks write places as (file+0x1234). This gives the address, or -1 for a library that is not ours.
  addressIn(file, at) {
    const o = this.others.find(x => x.from === file);
    return o ? at + o.shift : at < this.end && !/\.so(\.|$)/.test(file) ? at : -1;
  }

  section(name) {
    const s = this.sections.get(name);
    return s ? this.bytes.subarray(s.offset, s.offset + s.size) : Buffer.alloc(0);
  }

  // Where does every small block of code begin? The compiler made this list (-fsanitize-coverage=pc-table). first: the block is the start of a function.
  blocks() {
    const s = this.sections.get('__sancov_pcs'), out = [];
    for (const o of this.others) for (const x of o.elf.blocks()) out.push({ addr: x.addr + o.shift, first: x.first });
    if (!s) return out.sort((x, y) => x.addr - y.addr);
    const at = new Float64Array(s.size / 8), rela = this.sections.get('.rela.dyn'), b = this.bytes;
    for (let i = 0; i < at.length; i++) at[i] = Number(b.readBigUInt64LE(s.offset + i * 8));
    if (rela) for (let p = rela.offset; p < rela.offset + rela.size; p += 24) { const to = Number(b.readBigUInt64LE(p)) - s.addr; if (to >= 0 && to < s.size && b.readUInt32LE(p + 8) === 8) at[to / 8] = Number(b.readBigUInt64LE(p + 16)); }
    for (let i = 0; i + 1 < at.length; i += 2) if (at[i]) out.push({ addr: at[i], first: at[i + 1] === 1 });
    return out.sort((x, y) => x.addr - y.addr);
  }

  // The libraries that this program needs, for example libz.so.1
  needs() {
    const d = this.section('.dynamic'), names = this.section('.dynstr'), out = [];
    for (let p = 0; p + 16 <= d.length; p += 16) if (Number(d.readBigUInt64LE(p)) === 1) out.push(text(names, Number(d.readBigUInt64LE(p + 8))));
    return out;
  }

  // Does the program really use a function with this name? (A macro looks like a function in the source, but it has no name here.)
  hasFunction(name) {
    if (!this.names) {
      this.names = new Set();
      for (const which of ['.symtab', '.dynsym']) {
        const s = this.sections.get(which);
        if (s) for (let p = s.offset; p < s.offset + s.size; p += 24) if ([0, 2, 10].includes(this.bytes[p + 4] & 15)) this.names.add(text(this.bytes, this.list[s.link].offset + this.bytes.readUInt32LE(p)).split('@')[0]);
      }
    }
    return this.names.has(name) || this.names.has('__wrap_' + name) || this.names.has('__interceptor_' + name) || this.names.has('__isoc99_' + name) || this.names.has('__isoc23_' + name) || this.others.some(o => o.elf.hasFunction(name));
  }

  // Where does this global thing lie? 0: there is none with this name
  objectAt(name) {
    const s = this.sections.get('.symtab');
    if (s) for (let p = s.offset, names = this.list[s.link].offset; p < s.offset + s.size; p += 24) if ((this.bytes[p + 4] & 15) === 1 && text(this.bytes, names + this.bytes.readUInt32LE(p)) === name) return Number(this.bytes.readBigUInt64LE(p + 8));
    return 0;
  }

  // C++: every class with virtual functions has a table, and every object points to the table of its real class. "_ZTV6Circle" -> Circle
  tableAt(addr) {
    if (addr >= this.end) { const o = this.others.find(x => addr >= x.shift + x.elf.start && addr < x.shift + x.elf.end); return o ? o.elf.tableAt(addr - o.shift) : ''; }
    if (!this.tables) {
      const s = this.sections.get('.symtab');
      this.tables = [];
      if (s) for (let p = s.offset, names = this.list[s.link].offset; p < s.offset + s.size; p += 24) if ((this.bytes[p + 4] & 15) === 1 && this.bytes.toString('latin1', names + this.bytes.readUInt32LE(p), names + this.bytes.readUInt32LE(p) + 4) === '_ZTV') this.tables.push([Number(this.bytes.readBigUInt64LE(p + 8)), Number(this.bytes.readBigUInt64LE(p + 16)), text(this.bytes, names + this.bytes.readUInt32LE(p)).slice(4)]);
    }
    const t = this.tables.find(([a, size]) => addr >= a && addr < a + size);
    return t ? t[2] : '';
  }

  // Which function is at this address? Also works for functions without source code.
  functionAt(addr) {
    if (addr >= this.end) { const o = this.others.find(x => addr >= x.shift + x.elf.start && addr < x.shift + x.elf.end); return o ? o.elf.functionAt(addr - o.shift) : ''; }
    if (!this.functions) {
      this.functions = [];
      const s = this.sections.get('.symtab');
      if (s) {
        const names = this.list[s.link].offset;
        for (let p = s.offset; p < s.offset + s.size; p += 24) {
          if ((this.bytes[p + 4] & 15) === 2) this.functions.push([Number(this.bytes.readBigUInt64LE(p + 8)), names + this.bytes.readUInt32LE(p)]);
        }
        this.functions.sort((x, y) => x[0] - y[0]);
      }
    }
    let lo = 0, hi = this.functions.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.functions[m][0] <= addr) lo = m + 1; else hi = m; }
    return lo ? text(this.bytes, this.functions[lo - 1][1]) : '';
  }
}

function text(b, at) { return b.toString('utf8', at, b.indexOf(0, at)); }

module.exports = { Elf, text };
