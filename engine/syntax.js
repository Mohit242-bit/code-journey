'use strict';
// Finds the parts of a C statement in the text: the condition, the body, the "else".
// It only counts brackets. That is enough, because the compiler already checked the code.
const source = require('./source');
const plain = new WeakMap();                                   // the lines of a file -> the same text without comments and texts

// The text of a file. Comments, texts and lines with # become spaces, so every letter keeps its place.
function clean(file) {
  const lines = source.lines(file);
  let p = plain.get(lines);
  if (p) return p;
  const raw = lines.join('\n'), out = raw.split(''), starts = [0], blank = (a, b) => { for (let i = a; i < b && i < out.length; i++) if (out[i] !== '\n') out[i] = ' '; };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '\n') { starts.push(i + 1); continue; }
    let end = i;
    if (c === '/' && raw[i + 1] === '/') { end = raw.indexOf('\n', i); if (end < 0) end = raw.length; } else if (c === '/' && raw[i + 1] === '*') { end = raw.indexOf('*/', i + 2); end = end < 0 ? raw.length : end + 2; } else if (c === '"' || c === "'") { end = i + 1; while (end < raw.length && raw[end] !== c && raw[end] !== '\n') end += raw[end] === '\\' ? 2 : 1; blank(i + 1, end); for (let q = i; q < end; q++) if (raw[q] === '\n') starts.push(q + 1); i = end; continue; } else if (c === '#' && !raw.slice(starts[starts.length - 1], i).trim()) { end = i; do { end = raw.indexOf('\n', end + 1); if (end < 0) end = raw.length; } while (raw[end - 1] === '\\' && end < raw.length); }
    if (end > i) { blank(i, end); for (let q = i; q < end; q++) if (raw[q] === '\n') starts.push(q + 1); i = end - 1; }
  }
  p = { raw, text: out.join(''), starts, known: new Map() };
  plain.set(lines, p);
  return p;
}
const at = (p, line, col) => (p.starts[line - 1] === undefined ? p.text.length : p.starts[line - 1] + Math.max(0, col - 1));
function lineOf(p, position) { let lo = 0, hi = p.starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (p.starts[m] <= position) lo = m + 1; else hi = m; } return lo; }

const PAIR = { '(': ')', '{': '}', '[': ']' };
function close(t, i) {                                         // the place after the bracket that closes the one at i
  const stack = [];
  for (; i < t.length; i++) { const c = t[i]; if (PAIR[c]) stack.push(PAIR[c]); else if (c === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return i + 1; } }
  return t.length;
}
const space = (t, i) => { while (i < t.length && /\s/.test(t[i])) i++; return i; };
const word = (t, i) => { const m = /^[A-Za-z_]\w*/.exec(t.slice(i, i + 80)); return m ? m[0] : ''; };

// The end of the statement that begins at i.
function skip(t, i, deep = 0) {
  i = space(t, i);
  if (i >= t.length || deep > 200) return i;
  if (t[i] === '{') return close(t, i);
  const w = word(t, i), open = space(t, i + w.length);
  if (/^(if|for|while|switch)$/.test(w) && t[open] === '(') {
    let end = skip(t, close(t, open), deep + 1);
    if (w === 'if') { const e = space(t, end); if (word(t, e) === 'else') end = skip(t, e + 4, deep + 1); }
    return end;
  }
  if (w === 'do') return simple(t, skip(t, open, deep + 1));
  if (w && t[open] === '(') { const after = space(t, close(t, open)); if (t[after] === '{') return close(t, after); }          // a loop macro: for_each(x) { ... }
  return simple(t, i);
}
function simple(t, i) { for (; i < t.length; i++) { if (PAIR[t[i]]) i = close(t, i) - 1; else if (t[i] === ';') return i + 1; else if (t[i] === '}') return i; } return i; }

/** The statement "if", "for", "while", "do", "switch" that begins on this line, or null.
 *  All places are [begin, end) in the text of the file.
 *  @returns {{kind: string, from: number, end: number, cond: number[], head: number[], body: number[], other: number[]|null, p: any}|null} */
function statementOn(file, line) {
  const p = clean(file);
  if (p.known.has(line)) return p.known.get(line);
  const t = p.text, from = at(p, line, 1), row = t.slice(from, t.indexOf('\n', from) < 0 ? t.length : t.indexOf('\n', from));
  const m = /\b(if|for|while|switch|do)\b/.exec(row) || /^\s*(\w+)\s*\(.*\)\s*\{\s*$/.exec(row), found = m ? build(p, m[1], from + m.index + m[0].indexOf(m[1]), row) : null;
  p.known.set(line, found);
  return found;
}
// The statement whose first word stands at place i. row: the line of it
function build(p, first, i, row) {
  const t = p.text, kind = /^(if|for|while|switch|do)$/.test(first) ? first : 'each', open = space(t, i + first.length);
  let found = null;
  {
    if (kind === 'do') { const body = [open, skip(t, open)], w = space(t, body[1]), a = space(t, w + 5); found = word(t, w) === 'while' && t[a] === '(' ? { kind, from: i, end: simple(t, a), cond: [a + 1, close(t, a) - 1], head: [w, close(t, a)], body, other: null, p } : null; } else if (t[open] === '(') {
      const end = close(t, open), next = space(t, end);
      if (kind === 'while' && t[next] === ';' && /}\s*$/.test(t.slice(0, i))) {                                               // } while (x);
        let b = i - 1, deep = 0;
        for (; b >= 0; b--) { if (t[b] === '}') deep++; else if (t[b] === '{' && !--deep) break; }
        found = { kind: 'do', from: b, end: next + 1, cond: [open + 1, end - 1], head: [i, end], body: [b, i], other: null, p };
      } else if (kind !== 'each' || !/^\w[\w\s*]*\b\w+\s*\(/.test(row)) {
        const body = [next, skip(t, next)];
        let other = null, cond = [open + 1, end - 1], each = null;
        if (kind === 'if') { const e = space(t, body[1]); if (word(t, e) === 'else') other = [e, skip(t, e + 4)]; }
        if (kind === 'for') { const parts = split(t, open + 1, end - 1); cond = parts[1] || cond; if (parts.length === 1) each = range(t, open + 1, end - 1); }
        found = { kind, each, from: i, end: (other || body)[1], cond, head: [i, end], body, other, p };
      }
    }
  }
  return found;
}
function split(t, a, b, sign = ';') { const out = []; let from = a; for (let i = a; i <= b; i++) { if (i === b || t[i] === sign) { out.push([from, i]); from = i + 1; } else if (PAIR[t[i]]) i = close(t, i) - 1; } return out; }

// for (auto &x : list) -> { names: ['x'], of: 'list' }
function range(t, a, b) {
  for (let i = a; i < b; i++) {
    if (PAIR[t[i]]) { i = close(t, i) - 1; continue; }
    if (t[i] === '?') return null;
    if (t[i] === ':' && t[i + 1] !== ':' && t[i - 1] !== ':') { const m = /(?:\[([^\]]*)\]|(\w+))\s*$/.exec(t.slice(a, i)); return m ? { names: (m[1] || m[2]).split(',').map(x => x.trim()), of: t.slice(i + 1, b).trim() } : null; }
  }
  return null;
}
const inside = (range, position) => !!range && position >= range[0] && position < range[1];
const textOf = (s, range) => s.p.raw.slice(range[0], range[1]).replace(/\s+/g, ' ').trim();
const position = (file, line, col) => at(clean(file), line, col);

/** The condition that goes on over more than one line and holds this place. */
function conditionAround(file, line, col) {
  const pos = position(file, line, col);
  for (let k = line - 1; k > Math.max(0, line - 12); k--) { const s = statementOn(file, k); if (s && inside(s.head, pos)) return s; }
  return null;
}
/** The text of a function, from its first line on. */
function functionRange(file, line) {
  const p = clean(file), t = p.text;
  let i = at(p, line, 1);
  while (i < t.length && t[i] !== '{' && t[i] !== ';') i = t[i] === '(' ? close(t, i) : i + 1;
  const end = t[i] === '{' ? close(t, i) : i;
  return { from: line, to: lineOf(p, Math.max(0, end - 1)), text: t.slice(at(p, line, 1), end) };
}

// ---------------------------------------------------------------- a whole function as a tree of statements

/** The body of the function whose first line is this one: { p, from, end, all }  all: its statements, the outer ones first */
function bodyOf(file, line) {
  const p = clean(file), t = p.text, known = p.bodies || (p.bodies = new Map());
  if (known.has(line)) return known.get(line);
  let i = at(p, line, 1);
  while (i < t.length && t[i] !== '{') i = t[i] === '(' ? close(t, i) : i + 1;
  while (/[\w>]/.test((/(\S)\s*$/.exec(t.slice(Math.max(0, i - 40), i)) || [])[1] || '') && /:/.test(t.slice(at(p, line, 1), i)) && t[close(t, i)] !== undefined && /^\s*[,{]/.test(t.slice(close(t, i), close(t, i) + 40))) { i = close(t, i); while (i < t.length && t[i] !== '{') i = t[i] === '(' ? close(t, i) : i + 1; }          // C++: Shop() : size{0} {
  const end = close(t, i), all = [], text = t.slice(i, end);
  for (const m of text.matchAll(/\b(if|for|while|switch|do)\b|\b(\w+)\s*(?=\()/g)) {
    const from = i + m.index, first = m[1] || m[2];
    if (!m[1] && (first === 'catch' || first === 'constexpr' || t[space(t, close(t, space(t, from + first.length)))] !== '{')) continue;
    const s = build(p, first, from, '');
    if (s && !all.some(x => x.kind === 'do' && s.kind === 'do' && x.cond[0] === s.cond[0])) all.push(s);
  }
  const body = { p, from: i, end, all: all.sort((a, b) => a.from - b.from), pieces: new Map() };
  known.set(line, body);
  return body;
}
/** The statements around this place, the inner one first. Its own head does not count: the "if" of a condition is not around it */
const around = (body, pos) => body.all.filter(s => inside(s.body, pos) || inside(s.other, pos)).reverse();
/** The simple statement, or the part of a head, that holds this place: { from, end, head }  head: the statement whose head it is */
function pieceAt(body, pos) {
  if (body.pieces.has(pos)) return body.pieces.get(pos);
  const { p } = body, t = p.text, trim = (a, b, head = null) => { while (a < b && /\s/.test(t[a])) a++; while (b > a && /\s/.test(t[b - 1])) b--; return { from: a, end: b, head }; };
  let found = null;
  const s = body.all.filter(x => inside(x.head, pos)).pop();
  if (s) {
    const open = t.indexOf('(', s.head[0]) + 1, parts = s.kind === 'for' ? split(t, open, s.head[1] - 1) : [[open, s.head[1] - 1]], q = parts.find(x => pos <= x[1]) || parts[parts.length - 1];
    found = trim(q[0], q[1], s);
  } else {
    const low = Math.max(body.from + 1, ...around(body, pos).map(x => (inside(x.body, pos) ? x.body[0] : x.other[0] + 4)));
    for (let i = space(t, low), n = 0; i < body.end && n < 50000; n++) {
      if (t[i] === '{' || t[i] === '}') { i = space(t, i + 1); continue; }
      const label = /^(?:case\b(?:[^:;{}]|::)*|\w+\s*):(?!:)/.exec(t.slice(i, i + 200));
      if (label && i + label[0].length <= pos) { i = space(t, i + label[0].length); continue; }
      const end = Math.max(i + 1, skip(t, i));
      if (pos < end) { found = trim(i, end); break; }
      i = space(t, end);
    }
    found = found || trim(pos, Math.max(pos + 1, simple(t, pos)));
  }
  body.pieces.set(pos, found);
  return found;
}
/** The calls in a piece of the text: [{ name, from, end, args: [[begin, end], …] }]  name: only this function */
function callsIn(p, from, end, name) {
  const t = p.text, out = [];
  for (const m of t.slice(from, end).matchAll(/([A-Za-z_]\w*)\s*\(/g)) {
    if ((name && m[1] !== name) || /^(if|for|while|switch|return|sizeof)$/.test(m[1])) continue;
    const open = from + m.index + m[0].length - 1, stop = close(t, open);
    out.push({ name: m[1], from: from + m.index, end: stop, args: t.slice(open + 1, stop - 1).trim() || p.raw.slice(open + 1, stop - 1).trim() ? split(t, open + 1, stop - 1, ',').map(([a, b]) => { while (a < b && /\s/.test(p.raw[a])) a++; while (b > a && /\s/.test(p.raw[b - 1])) b--; return [a, b]; }) : [] });
  }
  return out;
}

module.exports = { clean, bodyOf, around, pieceAt, callsIn, split, statementOn, close, conditionAround, functionRange, position, inside, textOf, lineOf: (file, pos) => lineOf(clean(file), pos), skip };
