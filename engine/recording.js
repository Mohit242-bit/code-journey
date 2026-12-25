'use strict';
// Reads the files that recorder.c wrote. Events are kept in flat arrays, because there can be millions.
const fs = require('fs');

const KIND = { LOAD: 1, STORE: 2, BLOCK: 3, ENTER: 4, LEAVE: 5, ALLOC: 6, FREE: 7, PRINT: 8, COPY: 9, FROM: 10, WAIT: 11, PROBLEM: 12, LINE: 13, THROW: 14, CAUGHT: 15 };       // LINE is not in the file: see quiet.js
const HEADER = 4096, BYTES = 24, MAGIC = 0x334a43n;

function readInto(fd, buffer, position) {
  for (let done = 0; done < buffer.length;) {
    const n = fs.readSync(fd, buffer, done, Math.min(1 << 28, buffer.length - done), position + done);
    if (!n) break;
    done += n;
  }
}

class Recording {
  constructor(path) {
    const fd = fs.openSync(path, 'r'), head = Buffer.alloc(96);
    try {
      readInto(fd, head, 0);
      const h = i => Number(head.readBigUInt64LE(i * 8));
      if (head.readBigUInt64LE(0) !== MAGIC) throw new Error('This is not a recording of this version. Please run the program again.');
      const capacity = h(1), total = h(2);
      this.base = h(3); this.threads = h(4); this.touched = h(5) !== 0; this.asked = h(6) !== 0; this.total = total;
      const n = this.n = Math.min(total, capacity);
      this.ring = h(8); this.saved = h(9); this.endedBy = h(10) - 1;      // endedBy: the thread in which the program failed, or -1
      this.short = h(7) !== 0 && (total > n || h(11) !== 0);                    // only the beginning was kept, and the run went on after it
      this.lost = this.short ? 0 : total - n;                  // how many of the oldest events were overwritten
      const raw = Buffer.from(new ArrayBuffer(n * BYTES));
      const oldest = this.lost ? total % capacity : 0;
      readInto(fd, raw.subarray(0, (n - oldest) * BYTES), HEADER + oldest * BYTES);
      if (oldest) readInto(fd, raw.subarray((n - oldest) * BYTES), HEADER);
      this.unpack(new Uint32Array(raw.buffer, 0, n * 6));
    } finally { fs.closeSync(fd); }
    this.data = fs.existsSync(path + '.data') ? fs.readFileSync(path + '.data') : Buffer.alloc(0);
    this.oldWriters = new Map();                               // address -> code address of the line that wrote it long ago
    if (this.lost && fs.existsSync(path + '.writers')) {
      const b = fs.readFileSync(path + '.writers');
      for (let p = 0; p + BYTES <= b.length; p += BYTES) this.oldWriters.set(Number(b.readBigUInt64LE(p)), Number(b.readBigUInt64LE(p + 8) & 0xffffffffffffn));
    }
  }

  unpack(u) {
    const n = this.n;
    this.kind = new Uint8Array(n); this.size = new Uint8Array(n); this.thread = new Uint16Array(n);
    this.addr = new Float64Array(n); this.lo = new Uint32Array(n); this.hi = new Uint32Array(n);
    this.where = new Int32Array(n);                            // number of the code address in this.codes
    this.codes = [];
    const known = new Map();
    let lastCode = -1, lastWhere = 0;
    for (let i = 0, p = 0; i < n; i++, p += 6) {
      const top = u[p + 1], code = u[p] + (top & 0xffff) * 4294967296;
      this.kind[i] = top >>> 16 & 15; this.size[i] = 1 << (top >>> 20 & 7); this.thread[i] = top >>> 23;
      this.addr[i] = u[p + 2] + u[p + 3] * 4294967296; this.lo[i] = u[p + 4]; this.hi[i] = u[p + 5];
      if (code !== lastCode) {
        let w = known.get(code);
        if (w === undefined) { w = this.codes.length; known.set(code, w); this.codes.push(code); }
        lastCode = code; lastWhere = w;
      }
      this.where[i] = lastWhere;
    }
  }

  /** Puts new events of one kind into the recording. before: in front of which events (sorted). where: the numbers of their code addresses. */
  insert(before, where, kind) {
    const n = this.n, m = n + before.length, from = {}, names = ['kind', 'size', 'thread', 'addr', 'lo', 'hi', 'where'];
    for (const x of names) { from[x] = this[x]; this[x] = new from[x].constructor(m); }
    for (let q = 0, i = 0, to = 0; q <= before.length; q++) {
      const end = q < before.length ? before[q] : n;
      for (const x of names) this[x].set(from[x].subarray(i, end), to);
      to += end - i; i = end;
      if (q < before.length) { this.kind[to] = kind; this.size[to] = 1; this.thread[to] = from.thread[end]; this.where[to] = where[q]; to++; }
    }
    this.n = m;
  }

  big(i) { return BigInt(this.hi[i]) << 32n | BigInt(this.lo[i]); }                     // the exact value
  number(i) { return this.hi[i] * 4294967296 + this.lo[i]; }                            // good for addresses and sizes
  bytes(i) {                                                                           // what a write put into memory
    if (this.isFill(i)) return Buffer.alloc(Math.min(this.length(i), 1 << 24), this.hi[i] >>> 24);
    if (this.kind[i] === KIND.COPY) { const v = this.big(i); return this.saves(Number(v >> 20n), Number(v & 0xfffffn)); }
    const b = Buffer.alloc(8);
    b.writeUInt32LE(this.lo[i], 0); b.writeUInt32LE(this.hi[i], 4);
    return b.subarray(0, Math.min(8, this.size[i]));
  }
  isFill(i) { return this.kind[i] === KIND.COPY && this.size[i] === 2; }                 // the same byte everywhere, like memset
  isError(i) { return this.size[i] === 2 || this.size[i] === 8; }                       // for PRINT: it went to the error output
  isExact(i) { return this.size[i] > 2; }                                                // for PRINT: we know exactly which line printed
  length(i) { return this.isFill(i) ? (this.hi[i] & 0xffffff) * 4294967296 + this.lo[i] : this.kind[i] === KIND.COPY ? Number(this.big(i) & 0xfffffn) : Math.min(8, this.size[i]); }
  // Saved texts and copies. The file is a ring too: null means that these bytes were overwritten long ago.
  saves(at, n) {
    if (at < this.saved - this.ring) return null;
    const here = at % this.ring;
    return here + n <= this.ring ? this.data.subarray(here, here + n) : Buffer.concat([this.data.subarray(here, this.ring), this.data.subarray(0, here + n - this.ring)]);
  }
  text(i) { const b = this.saves(this.addr[i], this.number(i)); return b ? b.toString('utf8') : ''; }           // for PRINT, PROBLEM and THROW
}

// Looks into a recording while the program is still running.
function quickLook(file) {
  try { const fd = fs.openSync(file, 'r'), b = Buffer.alloc(56); fs.readSync(fd, b, 0, 56, 0); fs.closeSync(fd); return { events: Number(b.readBigUInt64LE(16)), touched: b.readBigUInt64LE(40) !== 0n, asked: b.readBigUInt64LE(48) !== 0n }; } catch { return { events: 0, touched: false, asked: false }; }
}

module.exports = { Recording, KIND, quickLook };
