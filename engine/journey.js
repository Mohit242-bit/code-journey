'use strict';
// Turns a recording into something people can follow: calls, steps, loop rounds, and the memory at every step.
// One pass over all events. No guessing: what the recording does not say stays unknown.
const { Elf } = require('./elf');
const { Dwarf, variables, typeOf, sizeOf, members, lengths } = require('./dwarf');
const { boxOf, itemOf, inStd, hasTable } = require('./plus');
const { Recording, KIND } = require('./recording');
const { Memory, KNOWN, NOT_SET, UNKNOWN } = require('./memory');
const source = require('./source');
const { addQuietLines } = require('./quiet');
const { LOAD, STORE, BLOCK, ENTER, LEAVE, ALLOC, FREE, PRINT, COPY, FROM, PROBLEM, THROW, CAUGHT } = KIND;

const NOWHERE = { fn: '', file: '', line: 0, col: 0, die: null, own: false };
const PLUS = /\.(?:cc|cpp|cxx|c\+\+|C|hh|hpp|hxx|h\+\+|H|ipp|tpp)$/;                            // files with C++
const ONLY_END = /^\s*}[\s;]*$/;                                // a line with nothing but "}"
const BINDING = /\bauto\s*(?:const\s*)?&{0,2}\s*\[[\w\s,]+\]/;   // auto [a, b] = pair: the compiler reads a on this line, wherever it is used
const CELL = 64, BIG = 1 << 18;                                // BIG: from here on a write is not put into every cell

class Journey {
  /** @param {string} program  @param {string} recording
   *  @param {{own?: (file: string) => boolean}} [options]  own: does this file belong to the project? */
  constructor(program, recording, options = {}) {
    this.options = options;
    this.elf = new Elf(program);
    this.dwarf = new Dwarf(this.elf);
    const r = this.rec = new Recording(recording);
    if (this.elf.fixedPlace) r.base = 0;                       // then the addresses in the file are already the real ones
    r.low = r.base + this.elf.start; r.high = r.base + this.elf.end;
    for (const m of options.modules || []) { const e = new Elf(m.file), shift = m.base - r.base; this.elf.add(e, shift, m.from); this.dwarf.add(e, shift); }      // the libraries of the project
    addQuietLines(r, this.elf, this.dwarf, (file, line) => !!file && this.isOwn(file) && !/^\s*(?:[{}\s;]*|(?:}\s*)?else\s*{?|do\s*{?|default\s*:|case\b[^:]*:)\s*$/.test(source.line(file, line)));
    this.places = r.codes.map(code => this.place(code));
    this.files = new Set(this.places.filter(p => p.own).map(p => p.file));
    this.hasPlus = [...this.files].some(f => PLUS.test(f));
    this.walk();
  }

  place(code) {
    if (!code) return NOWHERE;
    const p = this.dwarf.place(code - this.rec.base - 1);
    p.own = !!p.file && this.isOwn(p.file) && !this.isMade(p.die);
    if (p.fn === '__cxx_global_var_init') p.fn = 'before main';
    if (p.own) p.col = source.column(p.file, p.line, p.col);
    p.name = null;
    return p;
  }
  isInlined(w) { const p = this.places[w]; if (p.inlined === undefined) p.inlined = !!p.die && this.dwarf.isInlined(this.rec.codes[w] - this.rec.base - 1); return p.inlined; }
  /** Is this a function of the C++ library? The screen does not show it as a call of its own. */
  isPlus(call) { return !call.own && (call.host >= 0 ? PLUS.test(this.calls[call.host].file) : PLUS.test(call.file) || /\/c\+\+\//.test(call.file)); }
  // Functions that nobody wrote: C++ makes some of them itself, for example to copy or to destroy a struct.
  isMade(die) {
    if (!die) return false;
    if (die.made === undefined) die.made = !!die.artificial || /^_GLOBAL__/.test(die.name || '') || (!!die.of && /=\s*default\b/.test(source.line(...this.firstLine(die))));
    return die.made;
  }
  firstLine(die) { const row = this.dwarf.rowAt(die.unit, die.low); return [row ? row[1] : '', row ? row[2] : 0]; }
  isOwn(file) { return (!file.startsWith('/usr/') || (this.options.root && file.startsWith(this.options.root + '/'))) && this.exists(file); }
  exists(file) {
    this.known = this.known || new Map();
    if (!this.known.has(file)) this.known.set(file, source.has(file) && (!this.options.own || this.options.own(file)));
    return this.known.get(file);
  }

  // Where did event i happen? Line 0 (made by the compiler) becomes the line of the function.
  at(i) {
    const p = this.places[this.rec.where[i]];
    if ((this.rec.kind[i] === ENTER || this.rec.kind[i] === LEAVE) && this.stepOf[i] >= 0) { const s = this.steps[this.stepOf[i]]; return { ...p, file: s.file, line: s.line, die: this.calls[s.call].die }; }      // a step that only calls a function
    if (p.line) return p;
    const c = this.calls[this.callOf[i]];
    return c ? { ...p, file: p.file || c.file, line: c.line } : p;
  }
  /** Where in the code does step n begin? For a step that only calls a function: the place of the call. */
  codeOfStep(n, e = this.steps[n].event) {
    const c = this.calls[this.callOf[e]], s = this.steps[n];
    if (!c || c.id === s.call) return this.rec.codes[this.rec.where[e]] - this.rec.base - 1;
    let k = c;
    while (k.parent >= 0 && k.parent !== s.call) k = this.calls[k.parent];
    return k.from ? k.from - this.rec.base - 1 : 0;
  }
  // The line that called this function.
  siteOf(call) {
    if (!call.sitePlace) call.sitePlace = this.siteAt(call.from);
    return call.sitePlace;
  }
  siteAt(code) {
    this.sites = this.sites || new Map();
    let p = this.sites.get(code);
    if (!p) this.sites.set(code, p = code ? this.place(code) : NOWHERE);
    return p;
  }
  /** An event inside a function of the C++ library: the line of ours that called it. { place, call, lib, event }  lib: the library function that we called. */
  ownSite(i) {
    let c = this.calls[this.callOf[i]], lib = null;
    while (c && !c.own) { lib = c; c = this.calls[c.parent]; }
    if (!c || !lib) return null;
    const place = this.siteOf(lib);
    return place.own && place.line ? { place, call: c, lib, event: lib.at } : null;
  }
  // The call in which event i happened. For a step that only calls a function: the caller.
  callAt(i) { return (this.rec.kind[i] === ENTER || this.rec.kind[i] === LEAVE) && this.stepOf[i] >= 0 ? this.steps[this.stepOf[i]].call : this.callOf[i]; }
  nameOf(i) {                                                  // the name in the source at event i
    const p = this.places[this.rec.where[i]];
    if (p.name === null) p.name = p.own ? source.nameAt(p.file, p.line, p.col) : '';
    if (!p.exact && p.own && this.rec.kind[i] === LOAD && this.callOf[i] >= 0) { p.exact = true; p.name = this.exactName(i, p); }
    if (p.own && !p.noCall) { p.noCall = true; if (/[.>]\w+$/.test(p.name) && PLUS.test(p.file)) { const t = source.line(p.file, p.line), at = t.indexOf(p.name); if (at >= 0 && /^\s*(?:<[^()]*>)?\(/.test(t.slice(at + p.name.length))) p.name = p.name.replace(/\s*(?:->|\.)\s*\w+$/, ''); } }      // v.size(): the variable is v
    return p.name;
  }
  // To read p->list[i], the program reads p, then p->list, then the element. All three stand at almost the same place in the text. Types and addresses tell which one it is.
  exactName(i, p) {
    const r = this.rec, call = this.calls[this.callOf[i]], code = r.codes[r.where[i]] - r.base - 1, size = r.size[i], { member, names } = source.namesAt(p.file, p.line, p.col);
    if (names.length < 2 || !call.die) return p.name;
    const fits = name => { const t = this.typeOfName(call, name, code); return !!t && !/^(array|struct|union)$/.test(t.tag) && sizeOf(t) === size; };
    if (member) return fits(names[0]) ? names[0] : p.name;
    const v = variables(call.die).filter(x => x.name === names[0] && x.lives(code)).pop(), g = v ? null : this.globalAt(r.addr[i]);
    const itself = v ? v.local && call.frame + v.die.frame === r.addr[i] : !!g && g.name === names[0] && g.addr === r.addr[i];
    if (itself && fits(names[0])) return names[0];
    return names.filter(n => n.endsWith(']') && fits(n)).pop() || p.name;
  }

  // ---------------------------------------------------------------- the one pass

  walk() {
    const r = this.rec, n = r.n, { kind, addr, thread, where } = r;
    this.calls = []; this.steps = []; this.loops = []; this.prints = []; this.errors = []; this.problems = []; this.throws = [];        // errors: what went to the error output. problems: what the checks said on the way
    this.callOf = new Int32Array(n).fill(-1); this.stepOf = new Int32Array(n).fill(-1);
    this.blocks = []; this.blockIndex = new Map(); this.liveBlock = new Map();
    this.bigCopies = []; this.unseen = new Map();             // unseen: address -> events where a value was suddenly another one
    this.lastStore = new Map(); this.storeBefore = new Int32Array(n).fill(-1); this.copyCells = new Map();
    this.filledBy = new Map();                                 // event of a call -> name of the library function that filled a variable there
    this.learned = new Set(); this.unset = []; this.findings = [];
    // If the beginning of the run is lost, we do not know the global variables. Only the fixed texts are as in the file.
    const memory = this.memory = r.lost ? new Memory(0, 0) : new Memory(r.low, r.high);
    if (r.lost) for (const f of this.elf.fixed) memory.write(r.base + f.addr, this.elf.bytes.subarray(f.offset, f.offset + f.size));
    const state = { memory, from: [], loose: [] }, stacks = [], gone = [];       // every thread has its own calls. gone: calls that we left with a jump
    const save = event => this.saved.push({ event, memory: memory.copy(), from: state.from.slice(), loose: state.loose.map(l => l && l.slice()) });
    this.saved = []; save(0);
    const every = Math.max(20000, Math.ceil(n / 50)), notebook = this.hasPlus ? this.elf.objectAt('__ubsan_vptr_type_cache') : 0, cache = notebook ? r.base + notebook : 0;

    for (let i = 0; i < n; i++) {
      if (i && i % every === 0) save(i);
      const k = kind[i], place = this.places[where[i]];
      const stack = this.stack = stacks[thread[i]] || (stacks[thread[i]] = []);
      if (k === BLOCK) { const e = this.after(i); if (e >= 0 && kind[e] === ENTER && this.places[where[e]].die === place.die) continue; }      // reported just before its function begins
      if ((k === ENTER || k === LEAVE) && this.isInlined(where[i])) { const c = stack[stack.length - 1]; if (c) this.callOf[i] = c.id; continue; }      // it has no frame of its own
      if (k === ENTER) {
        const frame = r.number(i), bottom = stack.length ? stack[0].frame : 0;          // a new call always lies below the open ones. So a call that lies deeper is over: longjmp
        if (frame <= bottom && frame > bottom - (1 << 26)) while (stack.length > 1 && stack[stack.length - 1].frame && stack[stack.length - 1].frame <= frame) { const x = stack.pop(); x.end = i; x.left = true; }
        const up = stack[stack.length - 1];
        if (up && up.own && addr[i]) {          // put(&words, "one", 1): this line reads nothing, so it has no step yet
          const site = this.siteAt(addr[i]), now = this.steps[up.step];
          if (site.own && site.line && site.die === up.die && (place.own || !ONLY_END.test(source.line(site.file, site.line))) && (!now || now.line !== site.line || now.file !== site.file)) {
            this.stepOf[i] = up.step = this.steps.length;
            this.steps.push({ event: i, call: up.id, file: site.file, line: site.line, back: up.back, freed: 0 });
            up.back = -1;
          }
        }
        const host = up ? (up.own ? up : this.calls[up.host]) : null;                       // host: the function of ours that is behind this call. For the screen it is the caller
        if (up && !place.own && up.own && up.step >= 0) this.stepOf[i] = up.step;
        if (place.own) for (let c = up; c && !c.own; c = this.calls[c.parent]) c.leads = true;       // a library function that calls one of ours: sort() with our own comparison
        const call = {
          id: this.calls.length, fn: place.fn || this.elf.functionAt(r.codes[where[i]] - r.base), from: addr[i], file: place.file, line: place.line, die: place.die, own: place.own, parent: up ? up.id : -1, host: host ? host.id : -1,
          at: i, end: -1, frame, thread: thread[i], depth: host ? host.depth + 1 : 0, by: host ? host.step : -1, step: -1, back: -1, first: -1, last: -1, seen: [], pointer: null,
        };
        call.plus = call.own && PLUS.test(call.file || '');
        this.calls.push(call); stack.push(call); this.callOf[i] = call.id;
        this.apply(state, i);
        continue;
      }
      if (k === THROW) { const c = stack[stack.length - 1]; this.throws.push(this.thrown(i, c)); continue; }
      if (k === CAUGHT) {                                      // the exception jumped out of all calls that lie deeper
        while (stack.length > 1 && stack[stack.length - 1].frame && stack[stack.length - 1].frame < r.number(i)) { const x = stack.pop(); x.end = i; x.left = true; }
        const c = stack[stack.length - 1], t = this.throws.findLast(x => x.thread === thread[i] && x.caught < 0);
        if (c) { this.callOf[i] = c.id; c.back = -1; c.catches = t || null; }
        if (t && c) t.caught = c.id;
        continue;
      }
      // the end of a call is missing after longjmp or exit
      if (stack.length > 1 && place.die && k !== ALLOC && k !== PRINT && k !== FREE && stack[stack.length - 1].die !== place.die && stack.some(c => c.die === place.die)) {
        while (stack[stack.length - 1].die !== place.die) { const x = stack.pop(); x.end = i; x.left = true; gone.push(x); if (gone.length > 64) gone.shift(); }        // left: it never came to its own end
      } else if (stack.length && place.own && place.die && stack[stack.length - 1].die !== place.die && (k === LOAD || k === STORE || k === BLOCK)) {        // the program jumped back into a call that we had left: swapcontext()
        const q = gone.findLastIndex(x => x.die === place.die && x.thread === thread[i]);
        if (q >= 0) { const x = gone.splice(q, 1)[0]; x.end = -1; x.left = false; x.seen = x.seen || []; stack.push(x); }
      }
      if (!stack.length && place.own && (k === LOAD || k === STORE || k === BLOCK)) {        // the beginning of the run is overwritten: we start in the middle of a function
        const call = { id: this.calls.length, fn: place.fn, file: place.file, line: place.line, die: place.die, own: true, parent: -1, host: -1, at: i, end: -1, frame: 0, thread: thread[i], depth: 0, by: -1, step: -1, back: -1, first: -1, last: -1, seen: [], pointer: null, cut: true };
        this.calls.push(call); stack.push(call);
      }
      const call = stack[stack.length - 1];
      if (k === LOAD && cache && addr[i] >= cache && addr[i] < cache + 1024) continue;                      // the check "is this object really a Circle?" of the compiler has its own notebook
      if (call) this.callOf[i] = call.id;
      if (k === LEAVE) {
        if (call && !call.own) this.apply(state, i);
        if (call) {
          call.end = i; call.seen = null; stack.pop();
          const up = stack[stack.length - 1];
          if (up && (call.own || !PLUS.test(up.file || ''))) up.back = call.id;
          else if (up && call.leads && up.own) {               // sort() with our own comparison is over: now we see what it did
            const site = this.siteOf(call), kid = this.calls.findLast(c => c.own && c.by === up.step && c.id > call.id);
            if (site.own && site.line) { up.step = this.steps.length; this.stepOf[i] = up.step; this.steps.push({ event: i, call: up.id, file: site.file, line: site.line, back: kid ? kid.id : -1, freed: 0 }); }
          }
        }
        continue;
      }
      if (k === FROM) { this.apply(state, i); continue; }
      if (k === PROBLEM && r.size[i] === 2) { this.broken = this.broken || []; const h = call && (call.own ? call : this.calls[call.host]); if (h && h.step >= 0 && this.broken.length < 100) this.broken.push({ event: i, text: r.text(i), step: h.step, call: h.id, lib: call.id }); continue; }      // a rule of the C++ library
      if (k === PROBLEM) { this.problems.push({ event: i, text: r.text(i) }); if (call && call.step >= 0) this.stepOf[i] = call.step; continue; }
      if (k === ALLOC) { this.addBlock(i, place); this.apply(state, i); continue; }
      if (k === FREE) { this.freeBlock(i); if (call && call.step >= 0) { this.steps[call.step].freed = addr[i]; this.stepOf[i] = call.step; } continue; }
      if (k === PRINT) (r.isError(i) ? this.errors : this.prints).push(i);
      if (k === COPY) this.noteCopy(i);
      if (k === STORE) this.noteStore(i);
      if (k === PRINT && call && !(place.own && call.own)) {   // cout << x: a library function prints for our line
        const h = call.own ? call : this.calls[call.host];
        if (h && h.step >= 0) { const s = this.steps[h.step]; this.stepOf[i] = h.step; if (!call.own) (s.extra = s.extra || []).push(i); }
        continue;
      }
      if (!call || !(place.own || (!place.line && call.own))) { if (k === LOAD && this.hasPlus) this.noteUnseen(state, i); this.apply(state, i); continue; }
      if (call.plus && (k === BLOCK ? this.isTidying(i, call) : (k === STORE || k === LOAD) && call.slots && call.slots.has(r.addr[i]))) { this.apply(state, i); continue; }
      if (call.plus && (k === BLOCK || k === LOAD) && call.step >= 0 && this.steps[call.step].line !== place.line && this.isBinding(i, place)) { this.stepOf[i] = call.step; this.apply(state, i); continue; }
      this.stepFor(i, k, call, place);
      if (k === LOAD) this.load(state, i, call, place);
      else { this.apply(state, i); if (k === STORE || k === COPY) this.checkWrite(i, call, place, k); if (k !== COPY && k !== KIND.LINE && k !== KIND.WAIT) this.flagLoose(state, i, k, call, place); }
    }
    this.stack = stacks[Math.max(0, r.endedBy)] || stacks[0] || []; this.stacks = stacks;
    for (const c of this.calls) { c.seen = null; }
    this.steps.forEach((s, i) => { const c = this.calls[s.call]; if (c.first < 0) c.first = i; c.last = i; });
  }

  // C++ destroys the variables at the end of a block. The compiler makes hidden code for this, with a hidden number that says where to go on.
  // It carries the line of something else, so it must not look like a step.
  isTidying(i, call) {
    let d = this.after(i);
    for (let k = 0; k < 4 && d >= 0 && this.rec.kind[d] === BLOCK; k++) d = this.after(d);
    if (d >= 0 && this.rec.kind[d] === ENTER && !this.places[this.rec.where[d]].own && /~/.test(this.places[this.rec.where[d]].fn)) return call.step >= 0;
    const { kind, addr, size } = this.rec, hidden = e => size[e] === 4 && addr[e] < call.frame && addr[e] > call.frame - (1 << 20) && !(call.die && variables(call.die).some(v => v.local && addr[e] >= call.frame + v.die.frame && addr[e] < call.frame + v.die.frame + sizeOf(v.type))), line = e => this.places[this.rec.where[e]].line;
    let e = this.after(i);
    for (let k = 0; k < 3 && e >= 0 && kind[e] === BLOCK; k++) e = this.after(e);
    if (e < 0 || (kind[e] !== LOAD && kind[e] !== STORE) || !hidden(e) || !call.frame) return false;
    if (kind[e] === LOAD) { if (line(e)) return false; } else for (let q = this.after(e), k = 0; ; q = this.after(q), k++) { if (q < 0 || k > 3 || (kind[q] !== BLOCK && kind[q] !== LOAD)) return false; if (kind[q] === LOAD) { if (addr[q] !== addr[e] || line(q)) return false; break; } }
    (call.slots = call.slots || new Set()).add(addr[e]);
    return true;
  }

  // auto [a, b] = pair: when a is used later, the compiler reads it on the line where it was made
  isBinding(i, place) {
    if (!BINDING.test(source.line(place.file, place.line))) return false;
    let e = i;
    for (let k = 0; k < 4 && e >= 0 && this.rec.kind[e] === BLOCK; k++) e = this.after(e);
    if (e < 0 || this.rec.kind[e] !== LOAD || this.rec.size[e] !== 8) return false;
    const p = this.places[this.rec.where[e]];
    return p.line === place.line && p.col === place.col;
  }

  // An exception: { event, type, text, thread, call, step, caught }
  thrown(i, c) {
    const [type, ...rest] = this.rec.text(i).split('\n'), h = c && !c.own ? this.calls[c.host] : c;
    const x = { event: i, type, text: rest.join('\n'), thread: this.rec.thread[i], call: h ? h.id : -1, step: h ? h.step : -1, lib: -1, caught: -1 };
    for (let q = c; q && !q.own; q = this.calls[q.parent]) x.lib = q.id;                      // the library function that WE called
    if (h) this.callOf[i] = c.id;
    if (x.step >= 0) (this.steps[x.step].throws = this.steps[x.step].throws || []).push(x);
    return x;
  }

  // Does this event belong to the current step, or does a new one begin?
  stepFor(i, k, call, place) {
    const file = place.line ? place.file : call.file, line = place.line || call.line;
    let again = null;
    if (k === BLOCK) {                                         // a small block of code that we saw before in this call: a loop goes round
      const w = this.rec.where[i], q = call.seen.findIndex(x => x.where === w);
      if (q >= 0) { again = call.seen[q]; call.seen.length = q + 1; } else call.seen.push({ where: w, step: -1, loop: null });
    }
    const now = this.steps[call.step], last = again && (again.loop ? again.loop.rounds[again.loop.rounds.length - 1] : again.step);
    const quiet = now && !again && (!place.line || (k !== PRINT && k !== COPY && ONLY_END.test(source.line(file, line))));      // the compiler did something at a lonely "}": nothing to see for people
    const joined = again && now && now.line === line && now.file === file && last !== call.step;                                // "i++" and the check "i < n" of a loop are one step
    if (quiet || joined) { /* belongs to the step that we are in */ } else if (!now || now.line !== line || now.file !== file || again || (call.back >= 0 && (k === STORE || k === PRINT || k === COPY))) {
      call.step = this.steps.length;
      this.steps.push({ event: i, call: call.id, file, line, back: call.back, freed: 0 });
      call.back = -1;
      if (call.catches) { this.steps[call.step].catches = call.catches; call.catches = null; }
    }
    this.stepOf[i] = call.step;
    if (k === BLOCK) { const b = call.seen[call.seen.length - 1]; if (b.step < 0) b.step = call.step; }
    if (again) {
      if (!again.loop) { again.loop = { id: this.loops.length, call: call.id, file, line, rounds: [again.step] }; this.loops.push(again.loop); }
      again.loop.rounds.push(call.step);
    }
  }

  // The calls of the OTHER threads that are open at event e. A pointer often points into the thread that started this one.
  openElsewhere(e, mine = this.rec.thread[Math.min(e, this.rec.n - 1)]) {
    const out = [];
    if (this.stacks.filter(Boolean).length < 2) return out;
    if (!this.byThread) { this.byThread = []; for (const c of this.calls) (this.byThread[c.thread] = this.byThread[c.thread] || []).push(c); }
    this.byThread.forEach((list, t) => {
      if (t === mine) return;
      let lo = 0, hi = list.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].at < e) lo = m + 1; else hi = m; }
      for (let c = list[lo - 1], k = 0; c && k < 200; c = this.calls[c.parent], k++) if (c.end < 0 || c.end > e) out.unshift(c);
    });
    return out;
  }

  // The next event of the same thread. We look only a little ahead.
  after(i) { const { thread, n } = this.rec; for (let e = i + 1; e < n && e < i + 2000; e++) if (thread[e] === thread[i]) return e; return -1; }

  // ---------------------------------------------------------------- memory

  // What one event does to the memory. Used in the pass, and again later to rebuild the memory of any step.
  apply(s, i) {
    const r = this.rec, m = s.memory, a = r.addr[i], t = r.thread[i], loose = s.loose[t] || (s.loose[t] = []);
    switch (r.kind[i]) {
      case ENTER: {
        if (this.isInlined(r.where[i])) break;
        const die = this.places[r.where[i]].die, frame = r.number(i);
        if (die) for (const v of variables(die)) if (v.local && !(v.parameter && v.die.frame > 0)) m.mark(frame + v.die.frame, sizeOf(v.type), NOT_SET);
        for (const p of this.byValue(i)) {                     // a big struct as an argument: the compiler copies it without telling us
          if (p.from) { const x = m.snapshotOf(p.from, p.size); m.write(p.to, x.data, x.states); } else m.mark(p.to, p.size, UNKNOWN);
        }
        break;
      }
      case ALLOC: m.mark(a, r.number(i), NOT_SET); break;
      case LEAVE: { const c = this.calls[this.callOf[i]]; if (loose.length && c && !c.own && this.isPlus(c)) s.loose[t] = loose.filter(x => x.event < c.at); break; }       // what only the library read says nothing about our program
      case FROM: s.from[t] = a; break;
      case COPY: {
        const from = s.from[t], bytes = r.isFill(i) ? null : r.bytes(i);
        let states = null;
        s.from[t] = 0;
        if (r.isFill(i)) { m.fill(a, r.length(i), r.hi[i] >>> 24); break; }
        if (!bytes) { m.mark(a, r.length(i), UNKNOWN); break; }                            // these bytes were not kept
        if (from) { states = m.states(from, bytes.length); for (let q = 0; q < states.length; q++) if (states[q] === UNKNOWN) states[q] = KNOWN; }      // a copy of "not set" is still "not set"
        m.write(a, bytes, states);
        break;
      }
      case STORE: {
        const q = loose.length ? loose.findIndex(x => x.size === r.size[i] && r.lo[x.event] === r.lo[i] && r.hi[x.event] === r.hi[i]) : -1;
        if (q < 0) { m.put(a, Math.min(8, r.size[i]), r.lo[i], r.hi[i]); break; }
        m.write(a, r.bytes(i), loose[q].states);
        loose.splice(q, 1);
        break;
      }
      case LOAD: {
        const size = Math.min(8, r.size[i]);
        if (m.notSet(a, size) && !this.learned.has(i)) { loose.push({ event: i, size: r.size[i], states: m.snapshotOf(a, size).states }); if (loose.length > 16) loose.shift(); break; }
        m.put(a, size, r.lo[i], r.hi[i]);                                  // now we know it, even if a library wrote it without telling us
      }
    }
  }

  // Big structs that this call got as arguments: where they are, and where they were copied from (if the source says it simply).
  byValue(i) {
    const { rec: r } = this, die = this.places[r.where[i]].die, call = this.calls[this.callOf[i]];
    if (!die) return [];
    if (die.big === undefined) die.big = variables(die).filter(v => v.parameter).map((v, k) => ({ v, k })).filter(x => x.v.local && x.v.die.frame > 0);
    if (!die.big.length) return [];
    const up = call && call.parent >= 0 ? this.calls[call.parent] : null, site = up ? this.siteOf(call) : null, text = site && site.line ? source.callAt(site.file, site.line, site.col) : null;
    return die.big.map(({ v, k }) => {
      const name = text && /^[A-Za-z_]\w*$/.test(text.args[k] || '') ? text.args[k] : null, code = up ? r.addr[i] - r.base - 1 : 0;
      const from = name && up.die && variables(up.die).filter(x => x.name === name && x.lives(code) && sizeOf(x.type) === sizeOf(v.type)).pop();
      const at = from ? from.local ? up.frame + from.die.frame : from.die.addr ? r.base + from.die.addr : 0 : 0;
      return { to: r.number(i) + v.die.frame, from: at, size: sizeOf(v.type), name: v.name };
    });
  }

  load(s, i, call, place) {
    const r = this.rec, a = r.addr[i], size = Math.min(8, r.size[i]);
    if (s.memory.notSet(a, size)) {
      const lib = this.filled(call, a, this.nameOf(i));
      if (lib) { this.learned.add(i); this.noteFilled(lib, a); }
    } else this.noteUnseen(s, i);
    this.apply(s, i);
    if (size === 8) call.pointer = { event: i, value: r.number(i), line: place.line };
    this.checkRoom(i, call, place);
  }

  // Somebody changed this value, and we did not see who. A write of another thread can be a moment late: that is no riddle.
  noteUnseen(s, i) {
    const r = this.rec, a = r.addr[i];
    if (!s.memory.differs(a, Math.min(8, r.size[i]), r.lo[i], r.hi[i])) return;
    const w = this.lastWrite(a, i);
    if (w < 0 || r.thread[w] === r.thread[i]) { const l = this.unseen.get(a); if (l) l.push(i); else this.unseen.set(a, [i]); }
  }

  // A value that was never set may be copied around. It is only a mistake when it is USED: in a decision, a calculation, or printed.
  flagLoose(s, i, k, call, place) {
    const t = this.rec.thread[i], loose = s.loose[t];
    if (!loose || !loose.length) return;
    s.loose[t] = loose.filter(x => {
      const here = this.callOf[x.event] === call.id, from = this.calls[this.callOf[x.event]];
      if (from && !from.own && this.isPlus(from)) return false;
      if (from && from.plus && this.ofLibrary(from, this.rec.addr[x.event])) return false;
      if (k === STORE) {
        if (!here || this.at(x.event).line !== place.line) return true;
        if (this.rec.addr[x.event] === this.rec.addr[i] && !/(\+\+|--|[-+*/%&|^]=|<<=|>>=)/.test(source.line(place.file, place.line))) return false;     // setting one bit field reads its neighbours first
      } else if (k === BLOCK && !here) return true;
      this.unset.push(x.event);
      return false;
    });
  }

  // C++: is this place a part of an object of the library, for example of a stream? Its functions are built already, so we do not see everything that they write.
  ofLibrary(call, a) {
    const v = call.die && call.frame && variables(call.die).find(x => x.local && a >= call.frame + x.die.frame && a < call.frame + x.die.frame + sizeOf(x.type));
    let t = v ? v.type : null, off = v ? a - call.frame - v.die.frame : 0;
    for (let k = 0; t && k < 8; k++) {
      if (t.tag === 'array') { t = typeOf(t); off %= sizeOf(t) || 1; continue; }
      if (t.tag !== 'struct') return false;
      if (boxOf(t) || inStd(t) || (off < 8 && hasTable(t))) return true;                              // off < 8: the arrow to the table of its virtual functions
      const m = members(t).find(m => off >= (m.offset || 0) && off < (m.offset || 0) + sizeOf(typeOf(m)));
      off -= m ? m.offset || 0 : 0; t = m ? typeOf(m) : null;
    }
    return false;
  }

  // Was this variable given to a library function that we do not watch? For example localtime_r(&t, &parts).
  filled(call, a, name) {
    const v = call.die && variables(call.die).find(x => x.local && a >= call.frame + x.die.frame && a < call.frame + x.die.frame + sizeOf(x.type));
    const base = v ? v.name : (/^\*?\s*(\w+)/.exec(name) || [])[1];
    if (!base) return null;
    const plus = PLUS.test(call.file), direct = plus || !v || (v.type && v.type.tag === 'array'), pattern = new RegExp((direct ? '(?<![\\w.>&]|->)&?\\s*' : '&\\s*') + base + '\\b(?!\\s*[-.[(=])', 'g'), done = new Set();
    for (let q = this.steps.length - 1; q >= Math.max(0, call.first < 0 ? this.steps.length - 5000 : call.first); q--) {
      const st = this.steps[q];
      if (st.call !== call.id || done.has(st.line)) continue;
      done.add(st.line);
      const t = source.line(st.file, st.line);
      if (plus && new RegExp(`>>\\s*${base}\\b`).test(t)) return { event: st.event, name: '>>' };                  // cin >> x
      for (const m of t.matchAll(pattern)) {
        let depth = 0, p = m.index - 1;
        while (p >= 0 && !(t[p] === '(' && !depth)) { depth += (t[p] === ')') - (t[p] === '('); p--; }
        const f = /(\w+)(?:<[^()]*>)?\s*$/.exec(t.slice(0, Math.max(p, 0)));
        if (f && !this.isOwnFunction(f[1]) && !/^(if|while|for|switch|return|sizeof|printf|puts|free|fprintf|assert|strlen|strcmp)$/.test(f[1])) return { event: st.event, name: f[1] };
      }
    }
    return null;
  }
  isOwnFunction(name) {
    if (!this.ownNames) { this.ownNames = new Set(); }
    if (this.ownNames.size === 0 || this.ownNames.units !== this.dwarf.units.length) {
      for (const u of this.dwarf.units) if (u.functions) for (const f of u.functions) if (f.name && !f.name.startsWith('__') && this.isOwn(this.firstLine(f)[0])) { this.ownNames.add(f.name); if (f.short) this.ownNames.add(f.short); }
      this.ownNames.units = this.dwarf.units.length;
    }
    return this.ownNames.has(name);
  }

  memoryAfter(n) { return this.memoryAt(this.endOf(n)); }
  // The memory right after this event. We start from the nearest saved copy and go on from there.
  // Careful: the next question changes the same memory. So use the answer first, or ask in the order of time.
  memoryAt(end) {
    const at = this.cursor;
    let from = this.saved[0];
    for (const s of this.saved) if (s.event <= end + 1) from = s;
    if (!(at && at.event <= end + 1 && at.event >= from.event)) this.cursor = { event: from.event, memory: from.memory.copy(), from: from.from.slice(), loose: from.loose.map(l => l && l.slice()) };
    const c = this.cursor;
    for (; c.event <= end; c.event++) this.apply(c, c.event);
    return c.memory;
  }
  // The last event of a step: before the next step begins, or before the program goes into or out of a function.
  endOf(n) {
    const { kind, thread, n: count } = this.rec;
    let i = this.steps[n].event;
    const t = thread[i];
    const ours = e => this.callOf[e] >= 0 && this.calls[this.callOf[e]].own && !this.isInlined(this.rec.where[e]);                  // functions of the C++ library belong to the line that calls them
    if (kind[i] === ENTER && ours(i)) return i - 1;
    const last = e => ours(e) || (kind[e] === ENTER && this.callOf[e] >= 0 && this.isEnd(this.calls[this.callOf[e]], this.steps[n].call));
    while (i + 1 < count && !(thread[i + 1] === t && (((kind[i + 1] === ENTER || kind[i + 1] === LEAVE) && last(i + 1)) || (this.stepOf[i + 1] >= 0 && this.stepOf[i + 1] !== n)))) i++;
    return i;
  }

  // At the end of a function the variables are destroyed. That is after the last step: people still want to see their values.
  isEnd(c, step) {
    if (c.parent !== step || c.own || !/~/.test(c.fn)) return false;
    if (c.over === undefined) { const p = this.siteOf(c); c.over = !p.line || source.line(p.file, p.line)[p.col - 1] === '}'; }
    return c.over;
  }

  // ---------------------------------------------------------------- blocks from malloc

  addBlock(i, place) {
    const b = { addr: this.rec.addr[i], size: this.rec.number(i), at: i, freed: -1, place, call: this.callOf[i] }, first = Math.floor(b.addr / 4096), end = Math.floor((b.addr + Math.max(1, b.size) - 1) / 4096);
    this.blocks.push(b); this.liveBlock.set(b.addr, b);
    for (let p = first; p <= Math.min(end, first + 4096); p++) { const l = this.blockIndex.get(p); if (l) l.push(b); else this.blockIndex.set(p, [b]); }
  }
  freeBlock(i) { const b = this.liveBlock.get(this.rec.addr[i]); if (b) { b.freed = i; this.liveBlock.delete(b.addr); } }
  blockAt(a, before = Infinity) {
    const l = this.blockIndex.get(Math.floor(a / 4096));
    if (l) for (let q = l.length - 1; q >= 0; q--) if (l[q].at < before && a >= l[q].addr && a < l[q].addr + Math.max(1, l[q].size)) return l[q];
    return null;
  }

  // ---------------------------------------------------------------- who wrote this?

  noteStore(i) { const a = this.rec.addr[i], old = this.lastStore.get(a); if (old !== undefined) this.storeBefore[i] = old; this.lastStore.set(a, i); }
  noteFilled(lib, a) { this.filledBy.set(lib.event, lib.name); this.fills = this.fills || new Map(); const l = this.fills.get(a); if (l) l.push(lib.event); else this.fills.set(a, [lib.event]); }
  noteCopy(i) {
    const a = this.rec.addr[i], n = this.rec.length(i);
    if (!this.rec.codes[this.rec.where[i]] && n > 4000) return;                          // the start values of the program
    if (n >= BIG) { this.bigCopies.push(i); return; }
    for (let c = Math.floor(a / CELL); c <= Math.floor((a + n - 1) / CELL); c++) { const l = this.copyCells.get(c); if (l) l.push(i); else this.copyCells.set(c, [i]); }
  }
  // The last event before `before` that wrote the byte at address a, or -1.
  lastWrite(a, before) {
    let best = -1;
    for (let d = 0; d < 8; d++) {
      let w = this.lastStore.get(a - d);
      if (w === undefined) continue;
      while (w >= before) w = this.storeBefore[w];
      while (w > best && Math.min(8, this.rec.size[w]) <= d) w = this.storeBefore[w];
      if (w > best) best = w;
    }
    for (const list of [this.copyCells.get(Math.floor(a / CELL)), this.fills && this.fills.get(a)]) {
      if (!list) continue;
      for (let q = list.length - 1; q >= 0 && list[q] > best; q--) {
        const c = list[q];
        if (c < before && (this.filledBy.has(c) || (this.rec.addr[c] <= a && a < this.rec.addr[c] + this.rec.length(c)))) { best = c; break; }
      }
    }
    for (let q = this.bigCopies.length - 1; q >= 0 && this.bigCopies[q] > best; q--) { const c = this.bigCopies[q]; if (c < before && this.rec.addr[c] <= a && a < this.rec.addr[c] + this.rec.length(c)) { best = c; break; } }
    for (let d = 0; this.unseen.size && d < 8; d++) for (const c of this.unseen.get(a - d) || []) if (c <= before && c > best && Math.min(8, this.rec.size[c]) > d) best = c;      // <=: the reading itself showed us the new value
    return best;
  }

  // ---------------------------------------------------------------- mistakes that the checks of the compiler do not see

  // The variable (local of an open call, or global) that holds address a.
  variableAt(a, stack = this.stack) {
    for (let q = stack.length - 1; q >= 0; q--) {
      const c = stack[q];
      if (c.die && c.frame && a <= c.frame) for (const v of variables(c.die)) if (v.local) { const from = c.frame + v.die.frame; if (a >= from && a < from + sizeOf(v.type)) return { name: v.name, type: v.type, addr: from, size: sizeOf(v.type), call: c }; }
    }
    return this.globalAt(a);
  }
  globalAt(a) {
    const x = a - this.rec.base;
    if (!this.elf.inside(x)) return null;
    for (const u of this.dwarf.units) if (u.globals) for (const g of u.globals) { const t = typeOf(g), size = sizeOf(t); if (x >= g.addr && x < g.addr + size) return { name: g.name, type: t, addr: g.addr + this.rec.base, size, call: null, die: g }; }
    return null;
  }
  // The type of a name like "it->name" in this call.
  typeOfName(call, name, code) {
    const parts = name.replace(/\s+|\w+::/g, '').match(/->|\.|\[[^[\]]*\]|\w+/g), real = x => (x && x.tag === 'reference' ? typeOf(x) : x);
    if (!parts || !call.die) return null;
    const here = variables(call.die).filter(v => v.name === parts[0] && (code === undefined || v.lives(code))).pop();
    let t = here ? here.type : null;
    if (!t && call.die.of) { const m = members(call.die.of).find(x => x.name === parts[0]); if (m) t = typeOf(m); }              // in a function of a class, its members have short names
    if (!t) for (const u of this.dwarf.units) { const g = u.globals && u.globals.find(x => x.name === parts[0]); if (g) { t = typeOf(g); break; } }
    t = real(t);
    for (let i = 1; t && i < parts.length; i++) {
      if (boxOf(t) && (parts[i][0] === '[' || parts[i] === '->')) { t = boxOf(t) === 'string' && parts[i][0] !== '[' ? null : real(itemOf(t)); if (parts[i] !== '->') continue; }
      if (parts[i] === '->' || parts[i] === '.') { if (t && t.tag === 'pointer') t = typeOf(t); const m = t && members(t).find(x => x.name === parts[i + 1]); t = m ? real(typeOf(m)) : null; i++; } else if (parts[i][0] === '[') t = t.tag === 'array' && lengths(t).length > 1 ? null : typeOf(t);
    }
    return t;
  }

  checkWrite(i, call, place, k) {
    if (this.findings.length) return;
    const r = this.rec, a = r.addr[i];
    if (k === COPY) {                                          // a library function wrote more than there is room
      if (!place.line) return;
      const n = r.length(i), name = source.filledArgument(place.file, place.line, place.col, 0).replace(/^\*/, ''), t = name && this.typeOfName(call, name), v = this.variableAt(a);
      const c = source.callAt(place.file, place.line, place.col);
      if (!c || this.isOwnFunction(c.name)) return;
      const room = t && t.tag === 'array' ? sizeOf(t) : v && !(v.type && v.type.declaration) ? v.addr + v.size - a : 0;      // declaration: only the name of the type is known, not its size
      if (room && n > room) this.findings.push({ kind: 'too_long', event: i, name: name || v.name, wrote: n, room });
      return;
    }
    this.checkRoom(i, call, place);
    const from = this.steps[call.step] && this.steps[call.step].back;                    // a function gave back the address of its own variable
    if (from >= 0 && r.size[i] === 8) {
      const c = this.calls[from], v = r.number(i), old = c.die && c.frame && v < c.frame && variables(c.die).find(x => x.local && v >= c.frame + x.die.frame && v < c.frame + x.die.frame + sizeOf(x.type));
      if (old) this.findings.push({ kind: 'dead_local', event: i, name: old.name, call: from });
    }
  }
  // a[i] where a points to a local array of another function: did i go outside?
  checkRoom(i, call, place) {
    if (this.findings.length || !call.pointer || call.pointer.line !== place.line) return;
    const a = this.rec.addr[i], p = call.pointer.value;
    if (a === p || Math.abs(a - p) > 1 << 20 || a < this.stackLow(call)) return;
    const name = this.nameOf(i);
    if (!name.endsWith(']') || !name.startsWith(this.nameOf(call.pointer.event) + '[')) return;
    const v = this.variableAt(p);
    if (v && v.call && v.type && v.type.tag === 'array' && (a < v.addr || a >= v.addr + v.size)) this.findings.push({ kind: 'outside', event: i, name, variable: v });
  }
  stackLow(call) { return call.frame ? call.frame - (1 << 20) : Infinity; }

  // ---------------------------------------------------------------- one step

  // All events of step n, without those of the functions that it called. Only what a library function printed for this line belongs to it.
  eventsOf(n) {
    const s = this.steps[n], out = [], { thread } = this.rec, t = thread[s.event];
    for (let i = s.event, end = this.callEnd(s.call); i <= end; i++) {
      if (thread[i] !== t) continue;
      const enter = this.rec.kind[i] === ENTER && this.callOf[i] !== s.call;
      if (enter && this.stepOf[i] > n && this.steps[this.stepOf[i]].call === s.call) break;
      if (this.stepOf[i] === n && !enter) out.push(i);
      else if (this.stepOf[i] > n && this.callOf[i] === s.call) break;
      else if (enter) { const c = this.calls[this.callOf[i]], stop = c.end < 0 ? end : c.end; if (s.extra) for (const e of s.extra) if (e > i && e < stop) out.push(e); if (c.end < 0) break; i = c.end; }
    }
    return out;
  }
  callEnd(c) { return this.calls[c].end < 0 ? this.rec.n - 1 : this.calls[c].end; }
}

module.exports = { Journey };
