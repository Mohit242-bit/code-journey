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
  let found = null;
  const m = /\b(if|for|while|switch|do)\b/.exec(row) || /^\s*(\w+)\s*\(.*\)\s*\{\s*$/.exec(row);
  if (m) {
    const kind = /^(if|for|while|switch|do)$/.test(m[1]) ? m[1] : 'each', i = from + m.index + m[0].indexOf(m[1]), open = space(t, i + m[1].length);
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
  p.known.set(line, found);
  return found;
}
function split(t, a, b) { const out = []; let from = a; for (let i = a; i <= b; i++) { if (i === b || t[i] === ';') { out.push([from, i]); from = i + 1; } else if (PAIR[t[i]]) i = close(t, i) - 1; } return out; }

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

module.exports = { statementOn, conditionAround, functionRange, position, inside, textOf, lineOf: (file, pos) => lineOf(clean(file), pos), skip };
