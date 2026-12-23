'use strict';
// Looks at the text of a source line. The recording knows WHERE something happened (line and column),
// this file finds out what is written there, for example the name "p->price".
const fs = require('fs');
let cache = new Map(), texts = null, other = null;
const split = new WeakMap();

const real = file => (other && file.startsWith(other.root + '/') ? other.folder + file.slice(other.root.length) : file);
function lines(file) {
  let t = cache.get(file);
  if (!t) { try { t = fs.readFileSync(real(file), 'utf8').replace(/\r$/gm, '').split('\n'); } catch { t = []; } cache.set(file, t); }
  return t;
}
const has = file => cache.has(file) || fs.existsSync(real(file));
const line = (file, n) => lines(file)[n - 1] || '';
/** The compiler counts bytes. A letter like "ü" has more than one byte. This gives the place in the text. */
function column(file, n, bytes) { const t = line(file, n); return bytes < 2 || /^[\x00-\x7f]*$/.test(t) ? bytes : Buffer.from(t).subarray(0, bytes - 1).toString().length + 1; }
/** Read the files from the disk again. instead: the files of the folder `root` are now in `folder` (an older version of the project). */
function forget(instead = null) { cache = new Map(); texts = null; other = instead; }
/** Use these texts, not the files on the disk. It is quick to go from one version to another and back. */
function remember(now) {
  if (texts === now) return;
  if (!split.has(now)) split.set(now, new Map(Object.entries(now).map(([f, t]) => [f, t.split('\n')])));
  cache = split.get(now); texts = now; other = null;
}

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

// All names that begin or go on at this column, the short ones first. For "p->list[i]" at p: p, p->list, p->list[i]. member: the column is at "list".
function namesAt(file, n, col) {
  const t = line(file, n), rest = t.slice(col - 1), m = AT_START.exec(rest);
  if (!m) return { member: false, names: [] };
  const before = BEFORE_MEMBER.exec(t.slice(0, col - 1)), names = [];
  let now = before ? before[0] : '';
  for (const part of m[0].match(/^\w+|\s*(?:->|\.)\s*\w+|\[[^[\]]*\]/g)) names.push(now += part);
  return { member: !!before, names };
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

// Which argument does a library function fill? The k-th one for scanf. Most functions fill the first one. An empty text: it can be more than one.
const SECOND = /^(read|recv|recvfrom|pread|fstat|stat|lstat|clock_gettime|accept|epoll_wait|waitpid|pthread_join|readlink|frexp|modf|gmtime_r|localtime_r|strto(l|ll|ul|ull|d|f)|realpath)$/;
function filledArgument(file, n, col, k) {
  const c = callAt(file, n, col);
  if (!c) return nameAt(file, n, col);
  if (/^(malloc|calloc|realloc|strn?dup|strtok(_r)?|getline|select)$/.test(c.name)) return '';
  const i = SECOND.test(c.name) ? 1 : c.name === 'socketpair' ? 3 : c.name === 'scanf' ? k + 1 : /^[sf]scanf$/.test(c.name) ? k + 2 : 0;
  return (c.args[i] || '').replace(/^&\s*/, '');
}

// The right side of "x = ...". Without "=" the text from the column on.
function rightSide(file, n, col) {
  const r = line(file, n).slice(Math.max(0, col - 1)), m = /(?<![=<>!])=(?!=)(.*)/.exec(r);
  return (m ? m[1] : r).split(/;|,(?![^()]*\))/)[0];
}
const indent = t => t.length - t.trimStart().length;

module.exports = { lines, line, column, has, forget, remember, nameAt, namesAt, args, callAt, filledArgument, rightSide, indent, PATH };
