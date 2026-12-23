'use strict';
// The bug card: where did it stop, which value was bad, and which way did that value come?
const path = require('path');
const { KIND } = require('./recording');
const { Trail, shortOf } = require('./trail');
const { Picture } = require('./picture');
const { statementOn, position, inside } = require('./syntax');
const { boxOf, contents, textOf, wordOf, LISTS } = require('./plus');
const source = require('./source');
const words = require('./words');
const { show, typeAt } = require('./values');
const { sizeOf, typeOf, nameOf, variables, members } = require('./dwarf');
const { LOAD, STORE, ENTER, LEAVE } = KIND;

// Forbidden by the C standard, but often harmless in real programs. These become notes, never "the failure".
const SMALL = /applying (?:zero|non-zero) offset|pointer index expression|misaligned address|null pointer passed as argument|left shift of/;
// Mistakes after which the normal program goes on, with a wrong number. So it is no crash.
const GOES_ON = /^(?:signed integer overflow|negation of|shift exponent|load of value \d+, which is not a valid value)/;
const COPIERS = /^(strcpy|strncpy|stpcpy|strcat|strncat|memcpy|memmove|memset|sprintf|vsprintf|snprintf|vsnprintf|fgets|fread|read|strlen|strcmp|gets)$/;

/** @param {import('./journey').Journey} j
 *  @param {{report: string, stderr: string, stdout: string, code: number, signal: number, timedOut: boolean, waiting?: boolean, seconds?: number, expected?: string, allSet?: boolean}} run
 *  allSet: the second check found that every value was set */
function makeCard(j, run) { return new Card(j, run).make(); }

class Card {
  constructor(j, run) {
    this.j = j; this.r = j.rec; this.run = run; this.trail = new Trail(j);
    this.card = { version: 2, status: 'ok', stopped: null, bad: [], chain: [], born: null, trail: 'complete', expected: run.expected === undefined ? null : run.expected, printed: null, notes: [] };
    this.origins = []; this.starts = [];                       // where the values were made, and from where we look further back
    this.last = -1;                                            // the last thing that the program did with its memory, in the thread that failed
    const failed = run.timedOut ? -1 : this.r.endedBy >= 0 && j.stacks[this.r.endedBy] ? this.r.endedBy : 0;
    this.thread = failed < 0 ? this.busiest() : failed;
    for (let i = this.r.n - 1; i >= 0 && this.last < 0; i--) if (this.r.thread[i] === this.thread && j.callOf[i] >= 0 && j.stepOf[i] >= 0 && (this.r.kind[i] === LOAD || this.r.kind[i] === STORE)) this.last = i;
  }

  make() {
    const { run, j, card } = this, complaints = [...run.report.matchAll(/(\S[^\n]*?):(\d+):\d+: runtime error: (.*)/g)];
    const wrong = this.goesOn = complaints.filter(m => GOES_ON.test(m[3])), good = run.expected === undefined || run.stdout.trim() === run.expected.trim();
    for (const m of complaints) m[1] = this.fullName(m[1]);
    const complaint = complaints.find(m => !SMALL.test(m[3]) && !GOES_ON.test(m[3])), memory = /ERROR: AddressSanitizer: (.*)/.exec(run.report);
    card.notes = complaints.filter(m => SMALL.test(m[3])).slice(0, 5).map(m => ({ file: m[1], line: +m[2], text: m[3] }));
    const hungry = /hard rss limit exhausted \((\d+)Mb/.exec(run.report);
    const rule = this.rule(complaint || memory || run.signal);
    if (rule && !(this.thrown() && this.thrown().event < rule.event)) this.brokenRule(rule, !!(complaint || memory || run.signal));
    else if (j.findings.length) this.own(j.findings[0]);
    else if (hungry) this.tooHungry(Number(hungry[1]));
    else if (complaint || memory) this.checker(complaint, memory);
    else if (run.waiting) { card.status = 'waits_for_input'; card.why = 'the program waits for input'; card.stopped = this.lastStep(); }
    else if (run.timedOut) this.neverEnds();
    else if (this.thrown()) this.nobodyCaught(this.thrown());
    else if (run.signal) this.stoppedItself();
    else if (wrong.length && !good) { this.tooBig(wrong[0]); card.also = `printed something else than expected`; }
    else if (!good && !(run.code && run.stderr.trim())) this.wrongOutput();
    else if (j.unset.length && !run.allSet && (run.expected === undefined || !good)) this.notSet();
    else if (run.code && run.stderr.trim() && (run.expected === undefined || !good)) this.gaveUp();
    else if (wrong.length && run.expected === undefined) this.tooBig(wrong[0]);
    if (card.status !== 'too_big') card.notes.unshift(...wrong.slice(0, 3).map(m => ({ file: m[1], line: +m[2], text: words.failure(m[3]) })));
    return this.finish();
  }

  // A program that did not end: which thread was working? If all of them slept: the main thread.
  busiest() {
    const { r } = this, count = new Map();
    for (let i = r.n - 1; i >= Math.max(0, r.n - 2000); i--) count.set(r.thread[i], (count.get(r.thread[i]) || 0) + 1);
    const lastOf = t => { for (let i = r.n - 1; i >= 0; i--) if (r.thread[i] === t) return i; return -1; }, main = lastOf(0);
    if (main >= 0 && r.kind[main] !== KIND.WAIT) return 0;
    const [t, n] = [...count].sort((a, b) => b[1] - a[1])[0] || [0, 0];
    return n >= 200 && r.kind[lastOf(t)] !== KIND.WAIT ? t : 0;
  }

  // ---------------------------------------------------------------- the kinds of failures

  tooBig(m) {
    const { card, j } = this, p = j.problems.find(x => x.text.includes(`${m[1]}:${m[2]}:`)), event = p ? p.event : -1, step = p ? j.stepOf[p.event] : -1;
    card.status = 'too_big'; card.why = words.failure(m[3]); card.detail = m[3];
    card.stopped = { file: m[1], line: +m[2] };
    if (card.stopped && step >= 0) card.stopped.step = step;
    this.add([{ kind: 'made', made: true, place: { file: m[1], line: +m[2] }, event: event >= 0 ? j.steps[step].event : -1 }], true, 'the number', 'wrong');
    if (event < 0) return;
    this.starts.push(event);
    const near = this.readsBefore(event), first = near.find(x => m[3].split(' ').includes(BigInt.asIntN(8 * Math.min(8, this.r.size[x]), this.r.big(x)).toString()));
    if (first !== undefined) this.add(this.trail.who(this.r.addr[first], first).slice(0, 3), false, j.nameOf(first), this.value(first));
  }

  // The program took more memory than we allow. Which line asked for the most, and gave nothing back?
  tooHungry(mb) {
    const { card, j, last } = this, lines = new Map();
    card.status = 'too_much_memory'; card.why = `the program used more than ${mb} MB of memory, so I stopped it`;
    if (last >= 0) card.stopped = this.spot(last);
    for (const b of j.blocks) {
      const p = b.place.own ? b.place : b.call >= 0 ? j.siteOf(j.calls[b.call]) : null;
      if (!p || !p.line) continue;
      const k = p.file + ':' + p.line, x = lines.get(k) || { place: p, bytes: 0, left: 0, count: 0, event: b.at };
      x.count++; x.bytes += b.size; if (b.freed < 0) x.left += b.size;
      lines.set(k, x);
    }
    const most = [...lines.values()].sort((a, b) => b.left - a.left).filter((x, i) => x.left && (!i || x.left > 1 << 20)).slice(0, 3);
    most.forEach((x, i) => this.add([{ kind: 'hungry', made: !i, place: x.place, event: x.event, text: `asked for ${size(x.left)}${x.count > 1 ? ` in ${x.count} blocks` : ''} that ${x.count > 1 ? 'were' : 'was'} not given back` }]));
    if (!card.born) { card.born = card.stopped; card.trail = 'lost'; }
  }

  checker(complaint, memory) {
    const { card, r, j, last, trail } = this, all = this.run.report, message = complaint ? complaint[3] : memory[1];
    const stacks = all.split(/\n\s*\n/), frames = this.frames(stacks.find(s => /^\s*#0 /m.test(s)) || ''), own = frames.filter(f => f.own);
    card.status = 'crash'; card.detail = message; card.why = words.failure(message, all);
    if (/address 0x[0-9a-f]{1,3}\b|zero page/.test(all) && /SEGV/.test(message)) card.why = words.failure('null pointer');
    card.stopped = complaint ? { file: complaint[1], line: +complaint[2] } : own[0] || (last >= 0 ? this.spot(last) : null);
    const inside = j.hasPlus && !(complaint && j.files.has(complaint[1])) && !(frames[0] && frames[0].own);       // it happened inside a function of the C++ library
    if (inside && complaint) { const site = this.libraryEnd(); if (site) card.stopped = { file: site.place.file, line: site.place.line, step: site.call.step }; }

    const stackAfter = title => { const p = all.indexOf(title); return p < 0 ? [] : this.frames(all.slice(p).split(/\n\s*\n/)[0]).filter(f => f.own); };
    const freed = stackAfter('freed by thread')[0];
    if (freed) { if (j.hasPlus && this.twoOwners(all, freed)) return; return this.add([{ kind: 'freed', made: true, place: freed, event: this.eventAt(freed) }]); }
    if (/stack-overflow/.test(message)) return this.tooDeep();

    const made = stackAfter('allocated by thread')[0], from = [];
    let offset = null, room = null;
    if (/heap-buffer-overflow/.test(message) && made) {        // two origins: where the room was made, and where the place was calculated
      const region = /(\d+)-byte region \[(0x[0-9a-f]+)/.exec(all), block = region && j.blockAt(Number(region[2]));
      if (block && last >= 0) { offset = r.addr[last] - block.addr; room = block; }
      this.add([{ kind: 'room', made: false, place: made, event: block ? block.at : -1 }], false);
      if (block) {
        const size = this.trail.reads(block.at).find(x => x.event !== undefined && (r.number(x.event) === block.size || (block.size === 1 && r.number(x.event) === 0)));
        if (size) {
          const way = this.trail.who(r.addr[size.event], size.event), origin = way.find(s => s.made);
          from.push(...way.map(s => s.made ? { ...s, kind: 'size', made: false } : s), ...(origin ? this.trail.parts(origin.event) : []));
          this.add(from, false);
        }
      }
    }
    if (/negative-size/.test(message)) {
      const n = BigInt(/size=(-\d+)/.exec(message)[1]);
      for (let q = last; q > Math.max(0, last - 12); q--) if (r.kind[q] === LOAD && r.big(q) === BigInt.asUintN(8 * Math.min(8, r.size[q]), n)) return this.follow([q]);
      return this.follow([]);
    }
    if (memory && !complaint && frames[0] && !frames[0].own && COPIERS.test(frames[0].fn) && !/empty pointer/.test(card.why)) {      // a library function went too far. The mistake is the size, or this line
      const origin = from.find(s => s.kind === 'size');
      this.starts.push(...(room ? [room.at] : []), last);
      if (room) for (const s of trail.further([room.at], new Set(), 6)) if (s.kind === 'could') this.add([s], false);
      if (origin) card.born = this.placeOf(origin); else if (made) card.born = made;
      return this.add([{ kind: 'library', made: true, place: card.stopped, event: last }]);
    }

    const near = this.readsBefore(last), pick = test => near.filter(test).slice(0, 1);
    const isPointer = x => r.size[x] === 8, value = x => r.big(x);
    if (/cannot be represented/.test(message)) { const two = near.filter(x => r.size[x] === r.size[near[0]]).slice(0, 2); return this.follow(two); }
    if (/division/.test(message)) { if (this.zeroCall(complaint)) return; const zero = pick(x => value(x) === 0n); return zero.length ? this.follow(zero) : this.zeroGroup(complaint, near); }
    if (/null/.test(message) || /empty pointer/.test(card.why)) { const empty = pick(x => value(x) === 0n && isPointer(x)); if (j.hasPlus && this.emptyInside(empty.length ? empty[0] : -1)) return; return this.follow(empty.length ? empty : pick(isPointer)); }
    if (/integer overflow|shift/.test(message)) return this.add([{ kind: 'made', made: true, place: card.stopped, event: last }]);
    const index = /index (-?\d+)/.exec(message);
    if (index) return this.follow(pick(x => value(x) === BigInt.asUintN(8 * Math.min(8, r.size[x]), BigInt(index[1]))));
    if (offset !== null) {                                     // which of the numbers in this line was the place inside the block?
      const step = Math.min(8, r.size[last]), number = x => r.number(x), index = pick(x => x !== last && number(x) * step === offset);
      if (index.length) {
        const way = trail.who(r.addr[index[0]], index[0]), origin = way.find(s => s.made), size = from.find(s => s.kind === 'size');
        // malloc(n) and then p[n]: the same number made both, so the room is one too small. The same if a library counted what it wrote.
        const same = origin && size && origin.event === size.event && offset === room.size, counted = origin && origin.kind === 'library_gave' && offset === room.size;
        if (same || counted) card.born = this.placeOf({ place: made, event: room.at });
        return this.follow(index);
      }
    }
    const small = pick(x => r.size[x] === 4 && x !== last);
    if (/overflow|SEGV|underflow/.test(message)) return this.follow(small.length ? small : pick(isPointer));
    return this.follow(near.slice(0, 1));
  }

  // The end of the recording lies inside a function of the C++ library: which line of ours called it?
  libraryEnd() { const { j, r } = this; for (let i = r.n - 1; i >= 0; i--) if (r.thread[i] === this.thread && j.callOf[i] >= 0) return j.calls[j.callOf[i]].own ? null : j.ownSite(i); return null; }
  // u->name, and u is a smart pointer or an iterator: the empty pointer was read by a function of the library.
  emptyInside(after) {
    const { j, r, card } = this, step = j.steps[j.stack.filter(c => c.own && c.step >= 0).at(-1)?.step ?? -1];
    if (!step) return false;
    for (let i = r.n - 1; i > Math.max(after, step.event); i--) {
      if (r.thread[i] !== this.thread || r.kind[i] !== LOAD || r.size[i] !== 8 || r.big(i) !== 0n || j.callOf[i] < 0 || j.calls[j.callOf[i]].own) continue;
      const way = this.trail.who(r.addr[i], i), origin = way.find(s => s.made) || way.at(-1);
      if (!way.length) continue;
      const site = j.ownSite(i), none = site ? this.named(i, site.call.id, j.steps.indexOf(step), site.place).found.find(f => f.count === 0) : null;
      if (none && origin.event >= step.event) {                // *max_element(v.begin(), v.end()) of an empty list
        card.bad.push({ name: none.name, value: 'empty' }); card.why = `needs a value, but ${none.name} is empty`;
        this.whyEmpty(none.name, none.addr + wordOf(none.type), i);
        return true;
      }
      const v = j.variableAt(r.addr[i], [...this.trail.callsOpenAt(i)]), name = v && v.call && v.call.own ? v.name : this.nameInLine(r.addr[i], i);
      card.bad.push({ name: name || 'the pointer', value: 'NULL' });
      this.add(way, true, name || 'the pointer', 'NULL'); this.origins.push(origin); this.starts.push(origin.event, step.event);
      this.add([...this.trail.parts(origin.event), ...this.trail.decided(origin.event)], false);
      return true;
    }
    return false;
  }
  // Who made this container empty, or why was nothing put into it?
  whyEmpty(name, word, event) {
    const { trail } = this, way = trail.who(word, event), origin = way.find(s => s.made) || way.at(-1);
    if (!origin) return false;
    const checks = trail.neverFilled(origin.event);
    this.add(way, true, name); this.origins.push(origin); this.starts.push(origin.event, event, ...checks.map(c => c.event));
    this.add([...checks, ...trail.decided(origin.event)], false);
    return true;
  }
  // Which name in the line of ours stands for this address?
  nameInLine(addr, i) {
    const { j } = this, site = j.ownSite(i);
    if (!site) return '';
    const p = Picture.atEvent(j, i, site.call.id);
    for (const m of source.line(site.place.file, site.place.line).matchAll(new RegExp(source.PATH, 'g'))) for (const name of prefixes(m[0])) { const x = p.look(name); if (x && x.addr === addr) return name; }
    return '';
  }
  // A compiler that was called by make writes "src/main.c". Which of the files of this program is it?
  fullName(file) { return path.isAbsolute(file) || this.j.files.has(file) ? file : [...this.j.files].find(f => f.endsWith('/' + path.normalize(file))) || file; }
  // The text under the line of a division: 10 / (s - 3) -> "(s - 3)"
  under(complaint) {
    const col = complaint && +(new RegExp(`${complaint[2]}:(\\d+): runtime error: ${complaint[3].slice(0, 20)}`).exec(this.run.report) || [])[1];
    if (!col || !this.card.stopped) return '';
    const text = source.line(this.card.stopped.file, this.card.stopped.line), at = /[/%]=?/.exec(text.slice(col - 1));
    return at ? text.slice(col - 1 + at.index + at[0].length).trim() : '';
  }
  // 10 / (s - 3): no value was 0, but together they made 0. Which values were used?
  zeroGroup(complaint, reads) {
    const { j, card } = this, under = this.under(complaint);
    let end = 0, depth = 0;
    if (under[0] !== '(') return;
    for (; end < under.length; end++) { depth += (under[end] === '(') - (under[end] === ')'); if (!depth) break; }
    const group = under.slice(0, end + 1), names = new Set((group.match(new RegExp(source.PATH, 'g')) || []).map(x => x.replace(/\s/g, ''))), used = [];
    for (const e of reads) { const name = j.nameOf(e).replace(/\s/g, ''); if (names.has(name) && !used.some(u => j.nameOf(u).replace(/\s/g, '') === name)) used.push(e); }
    card.bad.push({ name: group, value: '0' });
    this.follow(used);
  }
  // sum / v.size(): the 0 came out of a function
  zeroCall(complaint) {
    const { j, card, trail } = this, under = this.under(complaint);
    if (!/^\s*(?:\(\s*[\w:\s]+\)\s*|static_cast<[^>]*>\s*\(\s*)?[A-Za-z_][\w.>:-]*\s*\(/.test(under)) return false;                                    // under the line stands no call
    const call = trail.reads(this.r.n > this.last ? this.last + 1 : this.last).find(x => x.call !== undefined), event = this.endOfThread();
    const id = this.lastCallOn(card.stopped, event);
    void call;
    if (id < 0) return false;
    const c = j.calls[id], name = under.replace(/^\s*(\(\s*[\w:\s]+\)\s*|static_cast<[^>]*>\s*\(\s*)?/, '').match(/^[\w.>:-]+/)[0];
    card.bad.push({ name: `${name}()`, value: '0' });
    const box = c.own ? null : trail.boxOfCall(c);
    if (box && this.whyEmpty(name.replace(/(\.|->)\w+$/, ''), box.word, c.at)) return true;
    const way = trail.returned(id, event, 8, 0n);
    if (!way.length) return false;
    const end = way.find(s => s.made) || way.at(-1);
    this.add(way, true, name.replace(/(\.|->)\w+$/, '')); this.origins.push(end); this.starts.push(end.event, event);
    this.add([...trail.parts(end.event), ...trail.decided(end.event)], false);
    return true;
  }
  endOfThread() { const { r, j } = this; for (let i = r.n - 1; i >= 0; i--) if (r.thread[i] === this.thread && j.callOf[i] >= 0) return i; return -1; }
  // The last function that was called in this line and that gave something back
  lastCallOn(place, before) {
    const { j } = this;
    for (let q = this.trail.lastCallBefore(before); q >= 0; q--) { const c = j.calls[q]; if (c.parent < 0 || !j.calls[c.parent].own || c.end < 0 || this.trail.isAccess(c)) continue; const s = j.siteOf(c); if (s.line === place.line && s.file === place.file) return q; if (this.r.n - c.at > 5000) break; }
    return -1;
  }
  // C++: two objects hold the same pointer, and the destructor of the first one gives the memory back. The mistake is not the destructor: it is the line that made the second owner.
  twoOwners(all, freed) {
    const { j, r, card, trail } = this, address = /on (?:unknown )?address (0x[0-9a-f]+)/.exec(all) || /attempting double-free on (0x[0-9a-f]+)/.exec(all), block = address && j.blocks.findLast(b => b.freed >= 0 && Number(address[1]) >= b.addr && Number(address[1]) < b.addr + Math.max(1, b.size));
    if (!block) return false;
    let at = block.freed, call = j.callOf[at];
    while (call >= 0 && !j.calls[call].own) { at = j.calls[call].at; call = j.calls[call].parent; }
    if (call < 0 || !/~/.test(j.calls[call].fn)) return false;
    const load = before => { for (let i = before - 1; i >= 0 && i > before - 400; i--) if (r.kind[i] === LOAD && r.size[i] === 8 && r.number(i) === block.addr && r.thread[i] === r.thread[before]) return i; return -1; };
    const first = load(block.freed), second = load(this.last + 1 > block.freed ? this.last + 1 : r.n);
    if (first < 0) return false;
    const wayA = trail.who(r.addr[first], first), wayB = second > block.freed ? trail.who(r.addr[second], second) : [], key = s => { const p = this.placeOf(s); return p ? p.file + ':' + p.line : ''; }, known = new Set(wayB.map(key)), made = wayA.filter(s => key(s) && !known.has(key(s)) && !(s.event >= j.calls[call].at)).at(-1);
    this.add([{ kind: 'freed', made: false, place: freed, event: this.eventAt(freed) }], false);
    if (!made) return card.born = null, false;
    this.add([{ ...made, kind: 'second', made: true }]);
    this.add(wayB.filter(s => s.made).slice(0, 1).map(s => ({ ...s, made: false })), false, 'the memory');
    return true;
  }

  // Mistakes that we found ourselves in the recording.
  own(f) {
    const { card, j, r } = this;
    card.status = 'crash'; card.stopped = this.spot(f.event); card.first = true;
    if (f.kind === 'too_long') {
      card.why = `wrote ${f.wrote} bytes into ${f.name}, but it has room for ${f.room}`;
      card.bad = [{ name: f.name, value: `${f.wrote} bytes` }];
      this.add([{ event: f.event, kind: 'library', made: true }]);
    } else if (f.kind === 'dead_local') {
      const call = j.calls[f.call], step = call.last;
      card.why = `gave back the address of ${f.name}, which is gone when ${call.fn}() ends`;
      card.bad = [{ name: f.name, value: 'gone' }];
      this.add([{ event: step >= 0 ? j.steps[step].event : f.event, kind: 'made', made: true }]);
    } else {
      card.why = `${f.name} is outside ${f.variable.name}`;
      const near = this.readsBefore(f.event), index = near.filter(x => r.size[x] === 4);
      this.follow(index.length ? index.slice(0, 1) : near.slice(0, 1));
    }
  }

  tooDeep() {
    const { card, j } = this, deep = j.calls.findLast(c => c.own) || j.calls[j.calls.length - 1], seen = new Set();
    let check = null;
    for (const s of j.steps) if (s.call === (deep.host >= 0 ? deep.host : deep.parent) && !check && /\bif\b|\?/.test(source.line(s.file, s.line))) check = s;
    const depth = deep.depth + 1 + 0 * seen.size, ring = this.ring(deep);
    card.bad = [{ name: `${deep.fn}() calls itself`, value: `${depth} times` }];
    if (ring) { this.add([{ ...ring.stop, kind: 'closes', made: true }]); this.add(ring.way.filter(s => s !== ring.stop), false); this.starts.push(ring.stop.event); }
    this.add([check ? { kind: 'decided', made: true, place: { file: check.file, line: check.line }, event: check.event } : { kind: 'made', made: true, place: card.stopped, event: this.last }]);
  }

  // C++: the library checked itself and said no. { event, step, call, lib, fn, words, index }
  // v[5] alone is no mistake yet: many programs write &v[v.size()] and only calculate with the address. So here we wait for the crash.
  rule(crashed) {
    const { j } = this;
    for (const b of j.broken || []) {
      const inner = j.calls[b.lib];
      let outer = inner;
      while (outer.parent >= 0 && outer.parent !== b.call) outer = j.calls[outer.parent];
      const fn = shortOf(outer), text = b.text, name = nameOf(inner.die && inner.die.of), x = { ...b, outer, inner, fn, kind: '', index: null };
      if (/_M_engaged|_M_is_engaged|_M_has_value/.test(text)) x.kind = 'empty_optional';
      else if (/get\(\)|_M_get\(\)|_M_ptr/.test(text) && /null|pointer\(\)/.test(text)) x.kind = 'null';
      else if (/empty\(\)|_M_len > 0|_M_length > 0/.test(text)) x.kind = 'empty';
      else if (/(__n|__pos) <=? *(this->)?(size\(\)|_M_length|_M_len|_Nm)|_Nm > __n/.test(text)) x.kind = 'index';
      else if (/end\(\)/.test(text)) x.kind = 'end';
      if (!x.kind) continue;
      const soft = (x.kind === 'index' || (x.kind === 'empty' && fn === 'front')) && /^(vector|string)/.test(name);
      if (soft && !(crashed && this.crashStep() === b.step)) continue;
      return x;
    }
    return null;
  }
  crashStep() { return this.last >= 0 ? j_step(this.j, this.last) : -1; }
  brokenRule(x, crashed) {
    const { card, j, r } = this, site = j.siteOf(x.outer), box = r.addr, name = source.nameAt(site.file, site.line, site.col), self = this.boxAt(x, name);
    void box;
    card.status = crashed && this.crashStep() <= x.step + 1 ? 'crash' : 'not_there';
    card.stopped = { file: site.file, line: site.line, step: x.step };
    card.detail = x.text;
    const what = self && self.name ? self.name : 'the list', called = /^operator/.test(x.fn) ? '' : `${x.fn}() `;
    if (x.kind === 'empty_optional') card.why = `${self && self.name ? self.name : 'the optional'} is empty, there is no value in it`;
    else if (x.kind === 'null') { card.why = 'used an empty pointer (NULL)'; }
    else if (x.kind === 'end') card.why = `${called}got the end of the list: there is no value`;
    else if (x.kind === 'empty') card.why = `${called || 'this '}needs a value, but ${what} is empty`;
    const reads = this.readsBefore(this.eventBefore(x.outer.at, x.call));
    if (x.kind === 'index') {
      const at = this.argument(x.inner), count = self ? self.count : null, small = at !== null && at >= 0n && at < 1n << 62n;
      card.why = `place ${at === null ? '' : small ? at : BigInt.asIntN(64, at)} does not exist in ${what}${count === null ? '' : count ? `, it has only the places 0 to ${count - 1}` : ', it is empty'}`.replace('  ', ' ');
      const hit = at === null ? [] : reads.filter(e => BigInt.asIntN(8 * Math.min(8, r.size[e]), r.big(e)) === BigInt.asIntN(64, at) || r.big(e) === at);
      if (hit.length) { this.follow(hit.slice(0, 1)); if (self) { const way = this.trail.who(self.word, x.event); this.add(way.map(s => ({ ...s, made: false })), false, what); if (way.length) this.starts.push(way.at(-1).event); } return; }
    }
    if (self && self.addr && (x.kind === 'empty' || x.kind === 'index' || x.kind === 'empty_optional' || x.kind === 'null')) {       // who made it empty?
      card.bad = [{ name: what, value: x.kind === 'null' ? 'NULL' : x.kind === 'index' && self.count ? `${self.count} values` : 'empty' }];
      this.whyEmpty(what, self.word, x.event); this.starts.push(x.outer.at);
    }
    if (!card.chain.length) { this.add([{ kind: 'made', made: true, place: card.stopped, event: x.event }], true, 'the value', undefined); this.starts.push(x.outer.at); }
    if (this.trail.decided(x.outer.at).length) this.add(this.trail.decided(x.outer.at), false);
  }
  // The container (or pointer) that the library function worked on: its name, how many things are in it, and the place in memory that says so
  boxAt(x, name) {
    const { j } = this, die = x.outer.die && x.outer.die.of;
    if (!die) return null;
    const p = Picture.atEvent(j, x.event, x.call), self = x.outer.frame ? variables(x.outer.die).find(v => v.name === 'this') : null, addr = self && self.local ? p.behind(x.outer.frame + self.die.frame, 0) : 0;
    if (!addr) return null;
    const box = boxOf(die), c = LISTS.has(box) ? contents(p.memory, addr, die, 0) : null, clean = /^[A-Za-z_][\w.>-]*$/.test(name || '') ? name.replace(/(->|\.)\w+$/, m => (m.slice(-x.fn.length) === x.fn ? '' : m)) : '';
    p.n = x.step;
    const v = j.variableAt(addr, p.stack), other = prefixes((new RegExp(source.PATH).exec(source.line(j.siteOf(x.outer).file, j.siteOf(x.outer).line).slice(j.siteOf(x.outer).col - 1)) || [''])[0]).find(n => { const q = p.look(n); return q && q.addr === addr; }), t = box === 'string' ? textOf(p.memory, addr, die) : null;
    return { name: v && v.addr === addr && v.name !== 'this' ? v.name : other || clean, addr, count: c ? c.count : t ? t.length : null, word: addr + wordOf(die) };
  }
  argument(call) { const a = call.frame && call.die ? variables(call.die).find(v => v.parameter && v.name !== 'this') : null; if (!a || !a.local) return null; for (let e = call.at + 1; e < Math.min(this.r.n, call.at + 40); e++) if (this.r.kind[e] === STORE && this.r.addr[e] === call.frame + a.die.frame) return this.r.big(e); return null; }
  eventBefore(at, call) { const { j, r } = this; while (at >= 0 && !(j.callOf[at] === call && (r.kind[at] === LOAD || r.kind[at] === STORE))) at--; return at; }

  // The exception that ended the program: it was thrown last, and nobody caught it.
  thrown() { return this.run.signal === 6 && /terminate called/.test(this.run.stderr) ? this.j.throws.findLast(x => x.thread === this.thread) || null : null; }
  nobodyCaught(x) {
    const { card, j, run } = this, t = words.thrown(x);
    card.status = 'crash'; card.detail = `${x.type}: ${x.text}`;
    card.why = `nobody caught the exception ${t.type}${t.text ? `: ${t.text}` : ''}`;
    if (/terminate called recursively|noexcept/.test(run.stderr)) card.why += '';
    this.fromThrow(x);
    if (!card.stopped) card.stopped = this.lastStep();
    if (x.step >= 0 && card.stopped) card.stopped.step = x.step;
  }
  // Why was it thrown? A library function complains about a value that we gave to it. Our own "throw" stands behind a check.
  fromThrow(x) {
    const { card, j, r } = this, step = j.steps[x.step];
    if (!step) return;
    card.stopped = card.stopped || { file: step.file, line: step.line };
    if (x.lib < 0) return this.fromLastCheck(step, x.event);
    const site = j.siteOf(j.calls[x.lib]), number = /\(which is (\d+)\)/.exec(x.text);
    if (site.own && site.line) card.stopped = { file: site.file, line: site.line };
    let before = j.calls[x.lib].at;
    while (before >= 0 && !(j.callOf[before] === x.call && (r.kind[before] === LOAD || r.kind[before] === STORE))) before--;
    const near = this.readsBefore(before), hit = number ? near.filter(e => r.big(e) === BigInt(number[1]) || BigInt.asIntN(8 * Math.min(8, r.size[e]), r.big(e)) === BigInt.asIntN(64, BigInt(number[1]))) : [];
    const small = near.filter(e => r.size[e] <= 8 && !this.isAddress(e) && this.nameIsArgument(j.nameOf(e), site));
    if (hit.length) { this.follow(hit.slice(0, 1)); this.given(x, site, false); return; }
    if (this.given(x, site, true)) return;
    if (small.length) return this.follow(small.slice(0, 1));
    this.add([{ kind: 'thrown', made: true, name: words.thrown(x).type, place: card.stopped, event: x.event }]);
    this.starts.push(j.calls[x.lib].at);
    const why = this.trail.decided(j.calls[x.lib].at);
    this.add(why, false);
  }
  nameIsArgument(name, site) { return !!name && source.line(site.file, site.line).slice(Math.max(0, site.col - 1)).includes(name); }
  // m.at(key), stoi(text), text.substr(6): which texts and lists did this line give to the library?
  given(x, site, follow) {
    const { card, trail, j } = this, { found, p } = this.named(x.event, x.call, x.step, site);
    found.sort((a, b) => (LISTS.has(a.box) ? 1 : 0) - (LISTS.has(b.box) ? 1 : 0));                  // first the text that was wrong, then the map in which it is missing
    for (const f of found.slice(0, 2)) card.bad.push({ name: f.name, value: f.value });
    if (!follow || !found.length) return false;
    for (const f of found.slice(0, 2)) {
      const from = f.box === 'string' ? this.firstLetter(f, p) : f.addr + wordOf(f.type), way = trail.who(from, x.event), origin = way.find(s => s.made) || way.at(-1);
      if (!origin) continue;
      this.add(way, !card.born, f.name); this.starts.push(origin.event);
      if (f === found[0]) this.add([...trail.parts(origin.event), ...trail.decided(origin.event)], false);
    }
    this.starts.push(j.calls[x.lib].at);
    return card.chain.length > 0;
  }
  // The texts and containers that this statement names, with their values at this moment
  named(event, call, step, site) {
    const line = source.line(site.file, site.line), col = Math.max(0, site.col - 1), from = Math.max(line.lastIndexOf(';', col), line.lastIndexOf('{', col), line.lastIndexOf('}', col)) + 1, text = line.slice(from).split(';')[0], p = Picture.atEvent(this.j, event, call), found = [];
    p.n = step;
    for (const m of text.matchAll(new RegExp(source.PATH, 'g'))) for (const name of prefixes(m[0])) {
      const t = p.look(name), box = t && boxOf(t.type);
      if (!box || box === 'closed' || found.some(f => f.name === name)) continue;
      const v = p.value(t.addr, t.type, name);
      if (v.kind !== 'unset' && v.kind !== 'unknown') found.push({ name, value: v.text, ...t, box, count: LISTS.has(box) ? contents(p.memory, t.addr, t.type, 0).count : null });
    }
    return { found, p };
  }
  firstLetter(f, p) { const t = textOf(p.memory, f.addr, f.type); return t && t.length ? t.at : f.addr + 8; }
  isAddress(e) { const { r } = this; return r.size[e] === 8 && r.number(e) > 0x100000000; }

  // Did the function come back to a thing that it had already? Then the data goes round, and the function is not to blame. Which line made this last arrow?
  ring(deep) {
    const { j, r, trail } = this, up = c => (c.host >= 0 ? j.calls[c.host] : c.parent >= 0 ? j.calls[c.parent] : null), way = [];
    for (let c = deep; c && way.length < 100000; c = up(c)) if (c.own && c.die === deep.die) way.push(c);
    way.reverse();
    const thing = c => { for (let e = c.at + 1; e < Math.min(r.n, c.at + 12); e++) if (r.kind[e] === STORE && r.size[e] === 8 && r.number(e) > 65536) return r.number(e); return 0; }, seen = new Set();
    for (const c of way.slice(0, 2000)) {
      const t = thing(c);
      if (!t) return null;
      if (seen.has(t)) {
        for (let e = c.at - 1, n = 0; e >= 0 && n < 400; e--, n++) if (r.kind[e] === LOAD && r.size[e] === 8 && r.number(e) === t && r.thread[e] === c.thread) {
          const w = trail.who(r.addr[e], e), stop = w.filter(s => s.event >= 0 && j.calls[j.callAt(s.event)] && !way.includes(j.calls[j.callAt(s.event)])).at(0);
          return stop ? { stop, way: w } : null;
        }
        return null;
      }
      seen.add(t);
    }
    return null;
  }

  // abort() or assert(): the program found the problem itself. We look at its last check.
  stoppedItself() {
    const { card, run } = this, signal = run.signal, assertion = /Assertion [`'](.*)' failed/.exec(run.stderr);
    card.status = 'stopped_itself';
    card.why = assertion ? `assert(${assertion[1]}) is not true` : signal === 6 ? 'the program stopped itself with abort()' : `stopped by ${words.SIGNALS[signal] || 'signal ' + signal}`;
    if (signal !== 6) { if (this.last >= 0) card.stopped = card.born = this.spot(this.last); return; }      // it came from outside, or from kill(): no value is to blame
    this.fromLastCheck();
  }
  gaveUp() {
    const { card, run, j } = this;
    card.status = 'stopped_itself';
    card.why = `the program said "${run.stderr.trim().split('\n')[0].slice(0, 120)}" and ended with code ${run.code}`;
    const said = this.saidAt(), x = said >= 0 && j.throws.findLast(t => t.event < said && t.caught >= 0 && t.caught === j.calls[j.callOf[said]].id);      // catch (…) { cerr << "error"; return 1; }: the reason lies where it was thrown
    if (x) { const at = this.spot(said); this.fromThrow(x); const origin = { ...card.stopped }; card.stopped = at; if (origin.line !== at.line) this.add([{ kind: 'thrown', made: false, name: words.thrown(x).type, place: origin, event: x.event }], false); card.stopped.step = j.stepOf[said]; return; }
    this.fromLastCheck();
  }
  saidAt() { const { j } = this; const i = j.errors.filter(i => j.stepOf[i] >= 0).at(-1); return i === undefined ? -1 : i; }
  fromLastCheck(at, until) {
    const { card, j, r } = this, end = j.steps.length - 1;
    if (end < 0) return;
    // Where did it end? In the function that printed the last error, or else in the last function that was still open.
    const said = at ? undefined : j.errors.filter(i => j.callOf[i] >= 0 && j.stepOf[i] >= 0).at(-1), open = j.stack.filter(c => c.own && c.step >= 0).at(-1);
    const step = at || j.steps[said !== undefined ? j.stepOf[said] : open ? open.step : end], event = step.event, call = step.call, isCheck = s => /\b(if|while|for|switch|assert)\b/.test(source.line(s.file, s.line));
    card.stopped = { file: step.file, line: step.line };
    let check = null;
    for (let s = j.steps.indexOf(step); s >= 0 && !check; s--) if (j.steps[s].call === call && isCheck(j.steps[s])) check = j.steps[s];
    let from = check ? check.line : 0, to = from;
    if (check) { let open = brackets(source.line(check.file, from)); while (open > 0 && to < from + 9) open += brackets(source.line(check.file, ++to)); }
    const reads = [];
    for (let q = until !== undefined ? until : said !== undefined ? said : j.callEnd(call); q >= 0 && reads.length < 12; q--) {
      if (j.callOf[q] !== call) continue;
      if (r.kind[q] === ENTER) break;
      if (r.kind[q] !== LOAD && r.kind[q] !== STORE) continue;
      const line = j.at(q).line;
      if (r.kind[q] === LOAD && (!check || (line >= from && line <= to && this.inCheck(q, check)))) reads.push(q); else if (reads.length && check) break;
    }
    if (check) this.add([{ kind: 'check', made: false, place: { file: check.file, line: from }, event: check.event }], false);
    this.follow(this.trail.operands(reads), 3);
    if (this.origins.length) this.pastErrorNumber(this.origins[0]);
  }

  // if (left < 0) throw error(name): only what stands in the check decided something
  inCheck(e, check) {
    const p = this.j.places[this.r.where[e]], s = statementOn(check.file, check.line);
    if (!p.col || p.line !== check.line || !s || !s.cond) return true;
    const pos = position(p.file, p.line, p.col);
    return !inside(s.body, pos) && !inside(s.other, pos);
  }

  // The program made an error number itself: return -NO_SPACE. This number is never the cause. So we ask on: why did this line run?
  pastErrorNumber(origin, depth = 0) {
    const { card, j, r, trail } = this;
    if (depth > 4 || origin.event < 0 || origin.kind !== 'made') return;
    const at = j.at(origin.event), text = source.line(at.file, at.line);
    if (trail.uses(origin.event).some(u => u.event !== undefined && !(r.size[u.event] === 8 && r.number(u.event) > 4294967296)) || !/(\breturn\b|=)[\s(]*[-!~]?[\s(]*(\w+)[\s)]*;/.test(text)) return;
    const why = trail.reason(origin.event), check = why.filter(s => s.kind === 'decided' && s.event >= 0).at(-1);
    if (!why.length) return;
    this.add(why, false);
    const place = this.placeOf(check || why[0]);
    card.born = { file: place.file, line: place.line };        // better than the line with the number: the check that led to it
    if (!check) return;
    this.starts.push(check.event);
    const uses = trail.uses(check.event), values = [...new Map(uses.map(u => [u.call !== undefined ? 'c' + u.call : r.addr[u.event], u])).values()];
    if (values.length !== 1) return;                           // more than one value was compared: "further back" shows them all
    const way = trail.origin(values[0], check.event), next = way.find(s => s.made) || way.at(-1);
    if (!next) return;
    const e = values[0].event;
    this.add(way, false, e !== undefined ? j.nameOf(e) : undefined, e !== undefined ? this.value(e) : undefined);
    const to = this.placeOf(next);
    if (to && to.line) card.born = { file: to.file, line: to.line };
    this.starts.push(next.event);
    this.pastErrorNumber(next, depth + 1);
  }

  // The loop that is still running: of all open calls, the one with the most rounds.
  runningLoop() {
    const { j, last } = this, open = new Set();
    for (let c = j.callOf[last]; c >= 0; c = j.calls[c].parent) open.add(c);
    let best = null;
    for (const l of j.loops) {
      if (!open.has(l.call) || l.rounds.length < 4 || (best && best.rounds.length > l.rounds.length)) continue;
      const end = l.rounds.at(-1), after = j.calls[l.call].last;          // how many steps of this call came after its last round? In a running loop not many
      if (after - end <= Math.max(200, 3 * (end - l.rounds[0]) / l.rounds.length)) best = l;
    }
    return best;
  }
  neverEnds() {
    const { card, j, r, run } = this, seconds = run.seconds ? ` after ${Math.round(run.seconds)} ${Math.round(run.seconds) === 1 ? 'second' : 'seconds'}` : '';
    let { last } = this;
    card.status = 'never_ends'; card.why = 'the program did not end';
    // Every thread waits: say for what. This also shows two threads that wait for each other.
    const ends = j.stacks.map((s, t) => { if (!s || !s.length) return -1; for (let i = r.n - 1; i >= 0; i--) if (r.thread[i] === t && j.callOf[i] >= 0) return i; return -1; });
    if (ends[this.thread] >= 0 && r.kind[ends[this.thread]] === KIND.WAIT) {
      const waits = ends.map((event, t) => ({ event, thread: t, kind: 'waits', made: false })).filter(x => x.event >= 0 && r.kind[x.event] === KIND.WAIT && j.at(x.event).line);
      if (waits.length) {
        const first = waits.find(x => x.thread === this.thread) || waits[0], at = j.at(first.event), c = source.callAt(at.file, at.line, at.col);
        card.status = 'still_waits'; card.why = `the program was still waiting${c ? ` in ${c.name}()` : ''}${seconds}`; card.stopped = this.spot(first.event);
        if (j.stepOf[first.event] >= 0) card.stopped.step = j.stepOf[first.event];
        card.born = card.stopped;
        return this.add(waits, false);
      }
    }
    if (last < 0) return;
    const running = this.runningLoop();
    if (!running) { card.why = `the program was still working${seconds}`; card.stopped = this.spot(last); card.born = card.stopped; return; }
    card.rounds = running.rounds.length;
    if (j.callOf[last] !== running.call) last = j.steps[j.calls[running.call].last].event;
    const call = running.call, recent = [];
    for (let s = j.steps.length - 1; s >= 0 && recent.length < 60; s--) if (j.steps[s].call === call) recent.unshift(s);
    // A long recording can begin in the middle of a round. So the top of the loop is the first line with "while" or "for" among the lines that repeat.
    const top = recent.map(s => j.steps[s]).filter(s => /^\s*(?:}\s*)?(?:while|for|do)\b/.test(source.line(s.file, s.line)) && s.line >= running.line - 1).sort((a, b) => a.line - b.line)[0], loop = top || running;
    card.stopped = { file: loop.file, line: loop.line };
    const values = new Map();
    for (const s of recent) if (j.steps[s].line === loop.line) for (const e of j.eventsOf(s)) if (r.kind[e] === LOAD) { const n = j.nameOf(e); if (!values.has(n)) values.set(n, new Map()); values.get(n).set(r.big(e), e); }
    for (const [name, v] of values) if (v.size === 1 && name) { const e = [...v.values()][0]; card.bad.push({ name, value: this.value(e), note: 'never changes' }); }
    const at = [...new Map(recent.map(s => [j.steps[s].line, s])).entries()].sort((a, b) => a[0] - b[0]);
    this.add(at.map(([line, s]) => ({ kind: 'repeats', made: false, place: { file: j.steps[s].file, line }, event: j.steps[s].event })), false);
    card.born = card.stopped;
    // Values that were made before the loop and that the loop only reads: who made them?
    const begin = j.steps[recent[0]].event, lines = new Set(at.map(([line]) => line)), seen = new Set(), trail = this.trail;
    for (const s of recent) for (const e of j.eventsOf(s)) {
      if (r.kind[e] !== LOAD || seen.has(r.addr[e]) || seen.size > 12) continue;
      seen.add(r.addr[e]);
      const w = j.lastWrite(r.addr[e], e);
      if (w >= begin || (w < 0 && !r.oldWriters.has(r.addr[e])) || (w >= 0 && j.callOf[w] === call && lines.has(j.at(w).line))) continue;
      const way = trail.who(r.addr[e], e), end = way.find(x => x.made) || way.at(-1);
      if (!end) continue;
      this.starts.push(end.event);
      const type = typeAt(j, e), size = type && type.tag === 'pointer' ? sizeOf(typeOf(type)) : 0, to = r.number(e);
      if (r.size[e] === 8 && to && r.addr[e] >= to && r.addr[e] < to + size) {        // this pointer lies inside the thing that it points to
        this.add([{ ...way[0], kind: 'ring', made: false }], false, j.nameOf(e));
        const p = this.placeOf(way[0]);
        if (p) card.born = p;
      } else this.add([{ ...end, made: false }], false, j.nameOf(e), this.value(e));
    }
  }

  wrongOutput() {
    const { card, j, r, run } = this, got = run.stdout.split(/\s+/).filter(Boolean), want = run.expected.split(/\s+/).filter(Boolean);
    let k = 0;
    while (k < Math.max(got.length, want.length) - 1 && got[k] === want[k]) k++;
    const wrong = got[k] || '';
    card.status = 'wrong_output'; card.printed = wrong; card.why = `printed "${wrong}", expected "${want[k] || ''}"`;
    // Which print made the first wrong letter? Programs often print a word in many small pieces.
    const all = j.prints.map(i => r.text(i)), whole = all.join(''), spots = [...whole.matchAll(/\S+/g)], skipped = run.stdout.split(/\S+/g).length - 1 - spots.length;       // a long recording may have lost the first prints
    const hit = spots[k - Math.max(0, skipped)], good = want[k] || '';
    let same = 0;
    while (same < wrong.length - 1 && same < good.length && wrong[same] === good[same]) same++;
    if (hit && /\d/.test(wrong[same]) && !/^\D*$/.test(good)) while (same && /[\d.]/.test(wrong[same - 1])) same--;                     // 130 and 170: the number is wrong, not the letter "3"
    const at = hit ? hit.index + same : whole.length;
    let which = j.prints.length - 1;
    for (let q = 0, end = 0; q < all.length; q++) { end += all[q].length; if (at < end) { which = q; break; } }
    const i = j.prints[which];
    if (i !== undefined) {
      card.stopped = this.spot(i);
      const reads = this.trail.reads(i), events = reads.filter(x => x.event !== undefined && !this.trail.isFile(x.event)).map(x => x.event), number = /-?\d+(?:\.\d+)?/.exec(wrong);
      const same = number ? events.filter(e => isThe(r, e, number[0])) : [], from = reads.find(x => x.call !== undefined);
      if (j.hasPlus && this.wrongOrder(i, good, hit)) return;
      if (!same.length && from) {                               // printf("%d", f(x)): the value came straight out of a function
        const way = this.trail.returned(from.call, i, 8, null), end = way[way.length - 1];
        card.bad = [{ name: j.calls[from.call].fn + '()', value: wrong }];
        this.add([...way, ...this.trail.parts(end.event), ...this.trail.decided(end.event)]);
        this.starts.push(end.event, i);
        return;
      }
      const ours = events.filter(e => !(r.size[e] === 8 && r.number(e) > 0x500000000000 && r.number(e) < 0x800000000000 && !this.trail.isOurs(r.number(e))));
      this.starts.push(i);
      if (same.length) return this.follow(same.slice(0, 1));
      if (ours.length) return this.follow([...ours.filter(e => r.size[e] < 8), ...ours.filter(e => r.size[e] === 8)], 2);      // a text: first its length, then where it is
      card.trail = 'lost';                                     // we do not know which value was wrong. Only show why this line ran
      return this.add(this.trail.decided(i), false);
    }
    card.trail = 'lost';
  }

  // The expected value is in the same list, but at another place. Then the order is wrong, and a comparison function made the order.
  wrongOrder(i, want) {
    const { j, card, trail } = this, step = j.steps[j.stepOf[i]];
    if (!step || !want) return false;
    const p = new Picture(j, j.stepOf[i], true), good = unquote(want), text = v => unquote(v.text);
    for (const c of p.containers()) {
      const all = contents(p.memory, c.addr, c.type, 1000).items, has = (x, depth = 0) => { const t = x.type; return text(p.value(x.addr, t, '', 1)) === good || (depth < 2 && t.tag === 'struct' && !boxOf(t) && members(t).some(m => typeOf(m) && has({ addr: x.addr + (m.offset || 0), type: typeOf(m) }, depth + 1))); };
      const at = all.findIndex(x => has(x));
      if (at < 0 || all.length < 2 || !new RegExp(`\\b${c.name.replace(/^.*\./, '')}\\b`).test(source.line(step.file, step.line))) continue;
      const sorts = j.calls.filter(k => k.leads && !k.own && k.at < i && (k.parent < 0 || j.calls[k.parent].own)).slice(-20).reverse(), low = Math.min(...all.map(x => x.addr)), high = Math.max(...all.map(x => x.addr + sizeOf(x.type)));
      for (const s of sorts) {
        const mine = j.calls.find(k => k.own && k.at > s.at && (s.end < 0 || k.at < s.end) && k.first >= 0);
        if (!mine) continue;
        let touched = false;
        for (let e = s.at; e < (s.end < 0 ? i : s.end) && !touched; e++) touched = this.r.addr[e] >= low && this.r.addr[e] < high && (this.r.kind[e] === LOAD || this.r.kind[e] === STORE);
        if (!touched) continue;
        const last = j.steps[mine.last], site = j.siteOf(s);
        card.bad = [{ name: c.name, value: p.value(c.addr, c.type, c.name).text }];
        this.add([{ kind: 'order', made: true, place: { file: last.file, line: last.line }, event: last.event }]);
        this.add([{ kind: 'inside', made: true, name: shortOf(s), place: site, event: s.at }], false, c.name);
        this.starts.push(s.at);
        void trail;
        return true;
      }
    }
    return false;
  }

  notSet() {
    const { card, j } = this, i = j.unset[0];
    card.status = 'used_before_set'; card.stopped = this.spot(i);
    card.why = `${j.nameOf(i) || 'a value'} was used, but nobody ever set it`;
    this.follow([i], 1);
  }

  // ---------------------------------------------------------------- helpers

  // Everything that the statement around event `end` read, newest first.
  readsBefore(end) {
    const { j, r } = this, out = [];
    if (end < 0) return out;
    const call = j.callOf[end];
    for (let q = end; q >= 0 && out.length < 12; q--) {
      if (j.callOf[q] !== call) continue;
      if (r.kind[q] === ENTER || (r.kind[q] === STORE && q !== end) || (out.length && r.kind[q] === LOAD && j.at(q).line !== j.at(out[0]).line)) break;
      if (r.kind[q] === LOAD) out.push(q);
    }
    return out;
  }

  // Follow these values back. The first one decides what "born" is.
  follow(events, max = 2) {
    const { card, j, r, trail } = this;
    for (const e of events.slice(0, max)) {
      card.bad.push({ name: j.nameOf(e), value: this.value(e) });
      const way = trail.who(r.addr[e], e);
      if (!way.length) continue;
      const first = !card.born || !card.chain.some(c => c.main), origin = way.find(s => s.made) || way[way.length - 1];
      this.add(way, true, j.nameOf(e), this.value(e));
      this.origins.push(origin); this.starts.push(origin.event, e);
      if (origin.kind === 'unseen') card.trail = 'lost';
      if (first) {
        // If nobody ever wrote this place, then the question is: why did we look there? So we go on from the last line that we know.
        const from = origin.event >= 0 && origin.kind !== 'never' ? origin.event : Math.max(-1, ...way.filter(s => s.event >= 0 && r.kind[s.event] !== KIND.ALLOC && s !== origin).map(s => s.event));
        this.add([...trail.parts(from), ...trail.decided(from), ...trail.parts(e)], false);
        card.chain.forEach(c => { c.main = true; });
      }
    }
    if (!card.born) { card.born = card.stopped; if (!card.chain.length) card.trail = 'lost'; }
  }

  add(stops, mayBeBorn = true, name, value) {
    const { card, j } = this;
    for (const s of stops) {
      const place = this.placeOf(s);
      if (!place || !place.line) continue;
      const call = s.call !== undefined ? j.calls[s.call] : null, own = s.event >= 0 && this.r.kind[s.event] === STORE ? j.nameOf(s.event) : name;
      card.chain.push({ file: place.file, line: place.line, kind: s.kind, why: words.stop({ ...s, fn: call ? call.fn : '' }, own || name, value), made: s.made, step: s.event >= 0 ? this.stepNear(s.event) : -1 });
    }
    if (mayBeBorn && !card.born && stops.length) { const s = stops.find(x => x.made) || stops[stops.length - 1], p = this.placeOf(s); if (p && p.line) card.born = { file: p.file, line: p.line }; }
  }
  placeOf(s) { if (s.place && s.place.line) return { file: s.place.file, line: s.place.line }; if (s.event < 0) return null; return this.spot(s.event); }
  spot(i) { const p = this.j.at(i); return { file: p.file, line: p.line }; }
  stepNear(i) { const { stepOf } = this.j; for (let q = i; q < Math.min(this.r.n, i + 50); q++) if (stepOf[q] >= 0) return stepOf[q]; for (let q = i; q >= 0; q--) if (stepOf[q] >= 0) return stepOf[q]; return -1; }
  lastStep() { const s = this.j.steps[this.j.steps.length - 1]; return s ? { file: s.file, line: s.line } : null; }
  eventAt(place) { for (let s = this.j.steps.length - 1; s >= 0; s--) { const x = this.j.steps[s]; if (x.freed && x.line === place.line && x.file === place.file) return x.event; } return -1; }
  value(i) { return show(this.j, i); }

  // "#1 0x55.. (/path/program+0x105c12)" -> file and line, read from the program itself. No other tool, no internet.
  frames(text) {
    const { j } = this;
    return [...text.matchAll(/#\d+ 0x[0-9a-f]+\s+\((.*?)\+0x([0-9a-f]+)\)/g)].map(m => {
      const at = j.elf.addressIn(m[1], parseInt(m[2], 16)), inside = at >= 0, p = inside ? j.dwarf.place(at) : { file: '', line: 0, fn: '' };
      return { file: p.file, line: p.line, fn: p.fn || (inside ? j.elf.functionAt(at).replace(/^(__interceptor_|___interceptor_|__asan_)/, '') : ''), own: j.files.has(p.file) && !!p.line };
    });
  }

  finish() {
    const { card, j } = this, end = p => p && { ...p, text: source.line(p.file, p.line).trim() };
    const step = card.stopped && card.stopped.step;
    card.stopped = end(card.stopped); card.born = end(card.born);
    if (card.stopped && step >= 0) card.stopped.step = step;
    if (card.stopped && !(card.stopped.step >= 0)) card.stopped.step = this.stepOfStop();
    const places = new Map();                                  // every line once. If the value was made there, say that
    for (const x of card.chain) {
      const k = x.file + ':' + x.line, old = places.get(k);
      if (!old) places.set(k, { ...x, text: source.line(x.file, x.line).trim() }); else if (x.made && !old.made) Object.assign(old, x);
    }
    card.chain = [...places.values()].map(({ main, ...x }) => (void main, x));
    // Further back: more lines that had an influence, the nearest first. The screen shows them only on demand.
    const known = new Set(card.chain.map(x => x.file + ':' + x.line)), { trail, r } = this;
    if (card.stopped) known.add(card.stopped.file + ':' + card.stopped.line);
    card.more = /^(never_ends|still_waits)$/.test(card.status) ? [] : trail.further(this.starts.filter(e => e >= 0), known).map(x => {
      const store = x.event >= 0 && r.kind[x.event] === STORE, name = store ? j.nameOf(x.event) : x.name;
      return { file: x.place.file, line: x.place.line, kind: x.kind, why: words.stop({ ...x, fn: x.call !== undefined ? j.calls[x.call].fn : '' }, name, store ? this.value(x.event) : undefined), step: x.event >= 0 ? this.stepNear(x.event) : -1, text: source.line(x.place.file, x.place.line).trim() };
    });
    card.path = []; const last = this.last >= 0 ? j.callOf[this.last] : -1;
    for (let c = last; c >= 0; c = j.calls[c].parent) if (j.calls[c].own) card.path.push({ fn: j.calls[c].fn, file: j.calls[c].file, line: j.calls[c].line });
    card.path.reverse();
    if (card.path.length > 40) card.path = [...card.path.slice(0, 5), ...card.path.slice(-5)];
    return card;
  }
  stepOfStop() {
    const { card, j } = this;
    for (let s = j.steps.length - 1; s >= 0; s--) if (j.steps[s].line === card.stopped.line && j.steps[s].file === card.stopped.file && !(j.findings.length && j.steps[s].event > j.findings[0].event)) return s;
    return j.steps.length - 1;
  }
}

// "a.b[i].c" -> a, a.b, a.b[i], a.b[i].c
const prefixes = path => { const parts = path.replace(/\s/g, '').split(/(?=->|\.|\[)/); return parts.map((_, k) => parts.slice(0, k + 1).join('')); };
const j_step = (j, e) => { while (e >= 0 && j.stepOf[e] < 0) e--; return e < 0 ? -1 : j.stepOf[e]; };
const size = n => (n >= 10 << 20 ? `${Math.round(n / 2 ** 20)} MB` : n >= 10 << 10 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

function brackets(t) { return (t.match(/\(/g) || []).length - (t.match(/\)/g) || []).length; }

const unquote = t => t.replace(/^["']|["']$/g, '');

// Is the value at event e the printed number?
function isThe(r, e, text) {
  const size = Math.min(8, r.size[e]), b = Buffer.alloc(8);
  b.writeUInt32LE(r.lo[e], 0); b.writeUInt32LE(r.hi[e], 4);
  if (BigInt.asIntN(size * 8, r.big(e)).toString() === text || BigInt.asUintN(size * 8, r.big(e)).toString() === text) return true;
  if (!text.includes('.') || size < 4) return false;
  const v = size === 8 ? b.readDoubleLE(0) : b.readFloatLE(0);
  return Math.abs(v - Number(text)) < 10 ** -text.split('.')[1].length;
}

module.exports = { makeCard, base: p => path.basename(p), LEAVE };
