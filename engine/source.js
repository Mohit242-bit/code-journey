'use strict';
// Looks at the text of a source line. The recording knows WHERE something happened (line and column),
// this file finds out what is written there, for example the name "p->price".
const fs = require('fs');
const cache = new Map();

function lines(file) {
  let t = cache.get(file);
  if (!t) { try { t = fs.readFileSync(file, 'utf8').split('\n'); } catch { t = []; } cache.set(file, t); }
  return t;
}
const line = (file, n) => lines(file)[n - 1] || '';
const forget = () => cache.clear();
function remember(texts) { cache.clear(); for (const [f, t] of Object.entries(texts)) cache.set(f, t.split('\n')); }      // use these texts, not the files on the disk

const PATH = '[A-Za-z_]\\w*(?:\\s*(?:->|\\.)\\s*[A-Za-z_]\\w*|\\[[^\\[\\]]*\\])*';
const AT_START = new RegExp('^' + PATH), BEFORE_MEMBER = new RegExp(PATH + '\\s*(?:->|\\.)\\s*$');
const AFTER_PLUS = new RegExp('^(?:\\+\\+|--)\\s*(' + PATH + ')'), AT_END = new RegExp('(\\*?\\s*' + PATH + ')\\s*$');

// The name at this line and column.
function nameAt(file, n, col) {
  const t = line(file, n);
  if (col < 1 || col > t.length) return '';
  const rest = t.slice(col - 1), head = t.slice(0, col - 1), m = AT_START.exec(rest);
  if (m) {
    const before = BEFORE_MEMBER.exec(head);
    if (before) return before[0] + /^\w+(?:\[[^[\]]*\])*/.exec(m[0])[0];
    return /^\w+\s*(->|\.)/.test(m[0]) ? /^\w+/.exec(m[0])[0] : m[0];           // the first read of p->price reads p
  }
  const plus = AFTER_PLUS.exec(rest);
  if (plus) return plus[1];
  const end = AT_END.exec(head);
  return end ? end[1].trim() : '';
}

// Splits "a, f(b, c), d" at the commas outside brackets. Stops at the bracket that closes the call.
function args(text) {
  const out = [];
  let depth = 0, now = '', quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { now += c; if (c === '\\') now += text[++i] || ''; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; now += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c) && --depth < 0) break;
    if (c === ',' && !depth) { out.push(now.trim()); now = ''; } else now += c;
  }
  if (now.trim() || out.length) out.push(now.trim());
  return out;
}

// The function that is called at this column, and its arguments.
function callAt(file, n, col) {
  const m = /^(\w+)\s*\((.*)/.exec(line(file, n).slice(Math.max(0, col - 1)));
  return m ? { name: m[1], args: args(m[2]) } : null;
}

// Which argument does a library function fill? The k-th one for scanf.
function filledArgument(file, n, col, k) {
  const c = callAt(file, n, col);
  if (!c) return nameAt(file, n, col);
  if (/^(malloc|calloc|realloc|strn?dup)$/.test(c.name)) return '';
  const i = /^(read|recv|pread|fstat|stat|clock_gettime)$/.test(c.name) ? 1 : c.name === 'scanf' ? k + 1 : /^[sf]scanf$/.test(c.name) ? k + 2 : 0;
  return (c.args[i] || '').replace(/^&\s*/, '');
}

// The right side of "x = ...". Without "=" the text from the column on.
function rightSide(file, n, col) {
  const r = line(file, n).slice(Math.max(0, col - 1)), m = /(?<![=<>!])=(?!=)(.*)/.exec(r);
  return (m ? m[1] : r).split(/;|,(?![^()]*\))/)[0];
}
const indent = t => t.length - t.trimStart().length;

module.exports = { lines, line, forget, remember, nameAt, args, callAt, filledArgument, rightSide, indent, PATH };
