'use strict';
// Reads the diary of a language with objects (Python, JavaScript, Java). Every language has its own small recorder, but they all write the same words:
//   run.sites   one line for every place in the source text: ["F", number, file, text]  or  [number, place around it, file, line, column, end line, end column, kind, name, more]
//   run.tape    one line for every event. The letter says what happened, k is the number of a place:
//     s k         a line begins                      f k / F k      a new round of a for-loop / it has nothing left
//     v k value   the value of a name, of a calculation, or what a function gave back
//     a k object key value   object.key or object[key] was read
//     w k value   a name got a value                 W k object     object.key = … was done here. The changes come next
//     c k own object   a function will be called (own: 1 if it is a function of the project)
//     t k 0|1     is it true?                        e call k outer mark / l call ok   a function starts / is over
//     p i value   the argument number i              q k value      return
//     y k value / r call   a function falls asleep (yield) / goes on
//     n object kind type / o object key value / d object key / z object length    a new thing, and changes of its content
//     U           somebody changed the next thing, and we did not see who
//     x number type text file line more   an exception appears       h k number   it is caught here       X number   nobody caught it
//     Y number   it ended a thread                   C mark   a round of a loop. Functions that are made in it see the variables of this round
//     P text / E text   printed, printed as an error      T n   thread n goes on      . code / !   the end / stopped by us      R   a long run: this part begins here
//   A value: i5  f2.5  n (None, null)  U (undefined)  T  F  s"text"  S(length) "beginning of a long text"  o7 (object 7)  m2 (own module)  k"function f"  r"other text"  b"bytes"  u (nothing any more)
const fs = require('fs');
const path = require('path');

const OPS = 'svawWctelpqyrnodzxhXPETfFR.!NUYC', OP = Object.fromEntries([...OPS].map((c, i) => [c, i]));
const STATEMENTS = new Set(['line', 'if', 'while', 'for', 'try', 'except', 'match', 'branch', 'function', 'class', 'module', 'import']);

class Sites {
  constructor(file) {
    this.list = [null]; this.files = [];
    let base, now = 0;                                  // Python: the places of a file count from its start, and 7.5 is place 7 of this file
    const place = v => (Array.isArray(v) ? v.map(place) : typeof v === 'number' && !Number.isInteger(v) ? Math.floor(v) + base : v);
    for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!l) continue;
      let x;
      try { x = JSON.parse(l); } catch { break; }              // the last line can be cut off
      if (x[0] === 'F') { const text = x[3].replace(/\r\n?/g, '\n').replace(/^\ufeff/, ''); this.files[x[1]] = { path: x[2], text, lines: text.split('\n') }; base = x[4]; now = x[1]; continue; }
      if (base !== undefined) { for (let i = 0; i < 2; i++) x[i] = place(x[i]); x[2] = now; for (const k of Object.keys(x[9])) x[9][k] = place(x[9][k]); }
      const [id, up, f, line, col, endLine, endCol, kind, name, more] = x;
      this.list[id] = { ...more, id, up, file: f, line, col, endLine, endCol, kind, name };
    }
    for (const s of this.list) if (s && s.up && this.list[s.up]) (this.list[s.up].kids = this.list[s.up].kids || []).push(s.id);
  }
  get(k) { return this.list[k] || null; }
  pathOf(s) { const f = this.files[s.file]; return f ? f.path : ''; }
  /** The source text of a place, in one line. */
  text(s) {
    if (s.said === undefined) {
      const l = this.files[s.file] ? this.files[s.file].lines : [];
      s.said = (s.line === s.endLine ? (l[s.line - 1] || '').slice(s.col, s.endCol) : [(l[s.line - 1] || '').slice(s.col), ...l.slice(s.line, s.endLine - 1), (l[s.endLine - 1] || '').slice(0, s.endCol)].map(x => x.trim()).join(' ')).trim();
    }
    return s.said;
  }
  line(s) { const f = this.files[s.file]; return ((f && f.lines[s.line - 1]) || '').trim(); }
  statement(k) { let s = this.get(k); while (s && !STATEMENTS.has(s.kind)) s = this.get(s.up); return s; }
  inside(k, around) { for (let s = this.get(k); s; s = this.get(s.up)) if (s.id === around) return true; return false; }
  functionOf(k) { let s = this.get(k); while (s && s.kind !== 'function' && s.kind !== 'module') s = this.get(s.up); return s; }
}

/** All events in small tables. The same text of a value is only kept once. */
class Tape {
  constructor(folder) {
    this.sites = new Sites(path.join(folder, 'run.sites'));
    const parts = [path.join(folder, 'run.tape.old'), path.join(folder, 'run.tape')].filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8'));
    this.short = fs.existsSync(path.join(folder, 'run.short'));                                       // only the beginning was kept
    let all = 0;
    for (const p of parts) for (let i = 0; (i = p.indexOf('\n', i)) >= 0; i++) all++;
    this.op = new Uint8Array(all); this.a = new Int32Array(all); this.key = new Int32Array(all).fill(-1); this.val = new Int32Array(all).fill(-1);
    this.on = new Int32Array(all);                             // a k object …: the number of the object. Smaller than 0: a module of the project
    this.words = []; this.known = new Map(); this.n = 0; this.lost = 0;
    for (const p of parts) this.read(p);
  }
  word(t) { let i = this.known.get(t); if (i === undefined) { i = this.words.length; this.words.push(t); this.known.set(t, i); } return i; }
  read(p) {
    if (/^R\n/.test(p)) this.lost = 1;
    const second = this.n > 0;
    for (let i = 0, end; (end = p.indexOf('\n', i)) >= 0; i = end + 1) {
      const c = p[i], op = OP[c];
      if (op === undefined) continue;
      if (second && c === 'R') continue;                                                       // the second part begins with a copy of what we know already
      const n = this.n++, first = p.indexOf('\t', i), has = first >= 0 && first < end;
      this.op[n] = op;
      if (c === 'P' || c === 'E') { this.val[n] = this.word(p.slice(i + 1, end)); continue; }
      if (c === 'N') { this.key[n] = this.word(p.slice(i + 1, first)); this.val[n] = this.word(p.slice(first + 1, end)); continue; }
      this.a[n] = +p.slice(i + 1, has ? first : end);
      if (!has) continue;
      if (c === 'v' || c === 'w' || c === 'p' || c === 'q' || c === 'y' || c === 'z' || c === 't' || c === 'l' || c === 'h' || c === 'd' || c === 'W') { this.val[n] = this.word(p.slice(first + 1, end)); continue; }
      if (c === 'a') {                                         // object, key, value
        const one = p.indexOf('\t', first + 1), last = p.indexOf('\t', one + 1), name = p.slice(first + 1, one);
        this.on[n] = name[0] === 'm' ? -1 - Number(name.slice(1)) : +name.slice(1);
        this.key[n] = this.word(p.slice(one + 1, last)); this.val[n] = this.word(p.slice(last + 1, end));
        continue;
      }
      if (c === 'x') { this.val[n] = this.word(p.slice(first + 1, end)); continue; }
      const next = p.indexOf('\t', first + 1), two = next >= 0 && next < end;
      this.key[n] = this.word(p.slice(first + 1, two ? next : end));
      if (two) this.val[n] = this.word(p.slice(next + 1, end));
    }
  }
  valueAt(n) { return this.val[n] < 0 ? '' : this.words[this.val[n]]; }
  keyAt(n) { return this.key[n] < 0 ? '' : this.words[this.key[n]]; }
}

/** "s\"abc\"" -> what it is and how people write it: { kind: 'text', text: '"abc"', plain: 'abc' } */
function parse(raw, lang) {
  switch (raw[0]) {
    case 'i': return { kind: 'plain', text: raw.slice(1), number: Number(raw.slice(1)) };
    case 'f': return { kind: 'plain', text: lang.float(raw.slice(1)), number: Number(raw.slice(1).replace('inf', 'Infinity')) };
    case 'n': return { kind: 'null', text: lang.none };
    case 'U': return { kind: 'null', text: 'undefined' };
    case 'T': return { kind: 'plain', text: lang.yes };
    case 'F': return { kind: 'plain', text: lang.no };
    case 's': { const t = JSON.parse(raw.slice(1)); return { kind: 'text', text: quote(t), plain: t }; }
    case 'S': { const at = raw.indexOf(' '), t = JSON.parse(raw.slice(at + 1)); return { kind: 'text', text: quote(t) + '…', plain: t, length: +raw.slice(1, at) }; }
    case 'b': return { kind: 'text', text: JSON.parse(raw.slice(1)) };
    case 'k': return { kind: 'thing', text: JSON.parse(raw.slice(1)) };
    case 'm': return { kind: 'thing', text: 'module' };
    case 'r': return { kind: 'plain', text: JSON.parse(raw.slice(1)) };
    case 'u': return { kind: 'unset', text: 'not there any more' };
    case 'o': return { kind: 'object', object: +raw.slice(1) };
    default: return { kind: 'unknown', text: '?' };
  }
}
const quote = t => `"${t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r')}"`;

module.exports = { Tape, Sites, OP, OPS, STATEMENTS, parse, quote };
