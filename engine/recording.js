'use strict';
// Reads the files that recorder.c wrote. Events are kept in flat arrays, because there can be millions.
const fs = require('fs');

const KIND = { LOAD: 1, STORE: 2, BLOCK: 3, ENTER: 4, LEAVE: 5, ALLOC: 6, FREE: 7, PRINT: 8, COPY: 9, FROM: 10, WAIT: 11 };
const HEADER = 4096, BYTES = 24, MAGIC = 0x324a43n;

function readInto(fd, buffer, position) {
  for (let done = 0; done < buffer.length;) {
    const n = fs.readSync(fd, buffer, done, Math.min(1 << 28, buffer.length - done), position + done);
    if (!n) break;
    done += n;
  }
}

class Recording {
  constructor(path) {
    const fd = fs.openSync(path, 'r'), head = Buffer.alloc(64);
    try {
      readInto(fd, head, 0);
      const h = i => Number(head.readBigUInt64LE(i * 8));
      if (head.readBigUInt64LE(0) !== MAGIC) throw new Error('This is not a recording of this version. Please run the program again.');
      const capacity = h(1), total = h(2);
      this.base = h(3); this.threads = h(4); this.touched = h(5) !== 0; this.asked = h(6) !== 0; this.total = total;
      const n = this.n = Math.min(total, capacity);
      this.short = h(7) !== 0 && total > n;                    // only the beginning was kept, and the run went on after it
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

  big(i) { return BigInt(this.hi[i]) << 32n | BigInt(this.lo[i]); }                     // the exact value
  number(i) { return this.hi[i] * 4294967296 + this.lo[i]; }                            // good for addresses and sizes
  bytes(i) {                                                                           // what a write put into memory
    if (this.kind[i] === KIND.COPY) { const v = this.big(i), at = Number(v >> 20n), n = Number(v & 0xfffffn); return this.data.subarray(at, at + n); }
    const b = Buffer.alloc(8);
    b.writeUInt32LE(this.lo[i], 0); b.writeUInt32LE(this.hi[i], 4);
    return b.subarray(0, Math.min(8, this.size[i]));
  }
  length(i) { return this.kind[i] === KIND.COPY ? Number(this.big(i) & 0xfffffn) : Math.min(8, this.size[i]); }
  text(i) { const at = this.addr[i]; return this.data.toString('utf8', at, at + this.number(i)); }           // for PRINT
}

// Looks into a recording while the program is still running.
function quickLook(file) {
  try { const fd = fs.openSync(file, 'r'), b = Buffer.alloc(56); fs.readSync(fd, b, 0, 56, 0); fs.closeSync(fd); return { events: Number(b.readBigUInt64LE(16)), touched: b.readBigUInt64LE(40) !== 0n }; } catch { return { events: 0, touched: false }; }
}

module.exports = { Recording, KIND, quickLook };
