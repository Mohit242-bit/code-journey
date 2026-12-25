'use strict';
// Which argument of printf("%d apples, %s\n", n, name) made which letters of the text? The format tells it exactly.
const ESCAPES = { n: '\n', t: '\t', r: '\r', 0: '\0', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b' };
const plain = t => t.replace(/\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)/g, (_, c) => (c[0] === 'x' && c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : /^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ESCAPES[c] !== undefined ? ESCAPES[c] : c));
const quoted = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CONVERSION = /%(?:(%)|([-+ #0']*)(\*|\d+)?(?:\.(\*|\d+)?)?(?:hh|h|ll|l|L|q|j|z|t)?([diouxXeEfFgGaAcspm]))/g;

/** "a %d" "b %s" as it stands in the code -> its text. null: there is something in it that we cannot read, for example a macro */
function literal(code) {
  let out = '', at = 0;
  for (const m of code.matchAll(/"((?:[^"\\]|\\[^])*)"|\bPRI([diouxX])\w*/g)) { if (code.slice(at, m.index).trim()) return null; out += m[2] ? m[2] : plain(m[1].replace(/\\\n/g, '')); at = m.index + m[0].length; }
  return code.slice(at).trim() ? null : out;
}
/** @param {string} code  the format, as it stands in the code  @param {string} text  what was printed
 *  @param {(k: number) => string|null} known  the text behind argument k, if we know it
 *  @returns {{from: number, to: number, arg?: number, kind?: string}[]|null}  arg: this argument made the letters from..to. Without it: they stand in the format itself */
function segments(code, text, known = () => null) {
  const format = literal(code), parts = [];
  if (format === null) return null;
  let at = 0, arg = 0;
  const word = t => { if (t) parts.push({ source: quoted(t) }); };
  for (const m of format.matchAll(CONVERSION)) {
    word(format.slice(at, m.index)); at = m.index + m[0].length;
    if (m[1]) { word('%'); continue; }
    if (m[3] === '*') arg++;
    if (m[4] === '*') arg++;
    const kind = m[5];
    if (kind === 'm') { parts.push({ source: '[^]*?' }); continue; }
    const t = kind === 's' ? known(arg) : null, cut = t !== null && m[4] && m[4] !== '*' ? t.slice(0, +m[4]) : t;
    const shape = kind === 's' ? (cut !== null && m[4] !== '*' ? quoted(cut) : '[^]*?') : kind === 'c' ? '[^]' : /[diu]/.test(kind) ? '[-+]?[\\d,.\']+' : /[xXo]/.test(kind) ? '(?:0[xX])?[0-9a-fA-F]+' : kind === 'p' ? '(?:0x[0-9a-f]+|\\(nil\\))' : '[-+]?(?:0x)?[\\d.,a-fA-F]*(?:[eEpP][-+]?\\d+|inf|nan|INF|NAN)?';
    parts.push({ source: m[3] ? ` *${shape} *` : (m[2].includes(' ') ? ' ?' : '') + shape, arg: arg++, kind: kind === 's' ? 's' : kind === 'c' ? 'c' : 'd' });
  }
  word(format.slice(at));
  // snprintf() can cut the end: then we compare only the parts that are there
  for (let n = parts.length; n > 0; n--) {
    const m = new RegExp('^' + parts.slice(0, n).map(p => `(${p.source})`).join('') + (n === parts.length ? '$' : '')).exec(text);
    if (!m) continue;
    let from = 0;
    const out = parts.slice(0, n).map((p, i) => ({ from, to: from += m[i + 1].length, arg: p.arg, kind: p.kind }));
    if (from < text.length && parts[n]) out.push({ from, to: text.length, arg: parts[n].arg, kind: parts[n].kind });
    return out;
  }
  return null;
}
module.exports = { segments, literal };
