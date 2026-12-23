'use strict';
// The memory of the program at one moment, rebuilt from the recorded writes.
// Every byte has a state: we do not know it, we know it, or the program never set it.
const UNKNOWN = 0, KNOWN = 1, NOT_SET = 2;
const PAGE = 4096, MOST = 1 << 26;                             // of one piece of memory we look at 64 MB at most

class Memory {
  constructor(low, high) { this.low = low; this.high = high; this.pages = new Map(); this.owner = {}; this.hot = -1; this.hotPage = null; this.same = new Map(); }     // low..high: the program file. What we do not know there is 0

  // A cheap copy. Pages are shared until one side writes.
  copy() {
    const m = new Memory(this.low, this.high);
    m.pages = new Map(this.pages);
    this.owner = {};                                           // from now on both sides must copy a page before they change it
    return m;
  }

  page(number) {
    let p = this.pages.get(number);
    if (p && p.owner === this.owner) return p;
    p = p ? { data: p.data.slice(), state: p.state.slice(), owner: this.owner } : { data: new Uint8Array(PAGE), state: new Uint8Array(PAGE), owner: this.owner };
    this.pages.set(number, p); this.hot = -1;
    return p;
  }

  write(addr, bytes, states) {
    for (let i = 0; i < bytes.length;) {
      const at = (addr + i) % PAGE, n = Math.min(PAGE - at, bytes.length - i), p = this.page(Math.floor((addr + i) / PAGE));
      p.data.set(bytes.subarray(i, i + n), at);
      if (states) p.state.set(states.subarray(i, i + n), at); else p.state.fill(KNOWN, at, at + n);
      i += n;
    }
  }

  // The quick way for one simple value of 1 to 8 bytes. Most events come through here.
  put(addr, size, lo, hi) {
    const at = addr % PAGE, number = (addr - at) / PAGE;
    if (at + size > PAGE) { const b = Buffer.alloc(8); b.writeUInt32LE(lo, 0); b.writeUInt32LE(hi, 4); this.write(addr, b.subarray(0, size)); return; }
    const p = this.hot === number && this.hotPage.owner === this.owner ? this.hotPage : (this.hot = number, this.hotPage = this.page(number)), { data, state } = p;
    for (let i = 0; i < size; i++) { data[at + i] = i < 4 ? lo >>> (8 * i) : hi >>> (8 * i - 32); state[at + i] = KNOWN; }
  }

  mark(addr, size, state) { this.all(addr, size, 0, state); }
  fill(addr, size, byte) { this.all(addr, size, byte, KNOWN); }
  // The same byte and the same state everywhere. All full pages are one and the same page, until somebody changes one.
  all(addr, size, byte, state) {
    this.hot = -1;
    for (let i = 0, end = Math.min(size, MOST); i < end;) {
      const at = (addr + i) % PAGE, n = Math.min(PAGE - at, end - i), number = Math.floor((addr + i) / PAGE);
      if (n === PAGE) {
        const key = byte * 4 + state;
        if (!this.same.has(key)) this.same.set(key, { data: new Uint8Array(PAGE).fill(byte), state: new Uint8Array(PAGE).fill(state), owner: null });
        this.pages.set(number, this.same.get(key));
      } else { const p = this.page(number); if (state === KNOWN) p.data.fill(byte, at, at + n); p.state.fill(state, at, at + n); }
      i += n;
    }
  }
  // Is there another value than the one that we expect? What we do not know cannot be wrong.
  differs(addr, size, lo, hi) {
    for (let i = 0; i < size; i++) if (this.state(addr + i) !== KNOWN) return false;
    for (let i = 0; i < size; i++) if (this.byte(addr + i) !== (i < 4 ? lo >>> (8 * i) : hi >>> (8 * i - 32)) % 256) return true;
    return false;
  }

  state(addr) {
    const p = this.pages.get(Math.floor(addr / PAGE)), s = p ? p.state[addr % PAGE] : UNKNOWN;
    return s === UNKNOWN && addr >= this.low && addr < this.high ? KNOWN : s;
  }
  byte(addr) { const p = this.pages.get(Math.floor(addr / PAGE)); return p && p.state[addr % PAGE] === KNOWN ? p.data[addr % PAGE] : 0; }

  // The bytes, or null if one of them is not known or not set.
  read(addr, size) {
    const out = Buffer.alloc(size);
    for (let i = 0; i < size; i++) { if (this.state(addr + i) !== KNOWN) return null; out[i] = this.byte(addr + i); }
    return out;
  }
  notSet(addr, size) {
    const at = addr % PAGE, number = (addr - at) / PAGE;
    if (at + size <= PAGE) {
      const p = this.pages.get(number);
      if (!p) return false;
      for (let i = 0; i < size; i++) if (p.state[at + i] === NOT_SET) return true;
      return false;
    }
    for (let i = 0; i < size; i++) if (this.state(addr + i) === NOT_SET) return true;
    return false;
  }
  snapshotOf(addr, size) {
    const data = new Uint8Array(size), states = this.states(addr, size);
    for (let i = 0; i < size; i++) data[i] = this.byte(addr + i);
    return { data, states };
  }
  states(addr, size) {
    const out = new Uint8Array(size);
    for (let i = 0; i < size;) {
      const at = (addr + i) % PAGE, n = Math.min(PAGE - at, size - i), p = this.pages.get(Math.floor((addr + i) / PAGE));
      if (p) out.set(p.state.subarray(at, at + n), i);
      if (addr + i + n > this.low && addr + i < this.high) for (let k = i; k < i + n; k++) if (out[k] === UNKNOWN && addr + k >= this.low && addr + k < this.high) out[k] = KNOWN;
      i += n;
    }
    return out;
  }

  // Text up to the end mark. "open" means: there is no end mark.
  text(addr, max) {
    const out = [];
    for (let i = 0; i < max; i++) {
      if (this.state(addr + i) !== KNOWN) return i ? { text: Buffer.from(out).toString(), open: true } : null;
      const c = this.byte(addr + i);
      if (!c) return { text: Buffer.from(out).toString() };
      out.push(c);
    }
    return { text: Buffer.from(out).toString(), open: true };
  }
}

module.exports = { Memory, UNKNOWN, KNOWN, NOT_SET };
