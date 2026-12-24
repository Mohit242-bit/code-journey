'use strict';
// Small helpers for the page. Texts from the program are only ever set as plain text, never as HTML.
const $ = id => document.getElementById(id);

/** h('b', {class: 'x', on: {click: f}, style: {'--d': 3}, data: {step: 4}}, 'text', otherElement) */
function h(tag, props, ...kids) {
  const e = tag === 'svg' || tag === 'path' || tag === 'marker' || tag === 'defs' ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.setAttribute('class', v); else if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f); else if (k === 'style') for (const [n, x] of Object.entries(v)) e.style.setProperty(n, x); else if (k === 'data') Object.assign(e.dataset, v); else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(3).filter(x => x !== null && x !== undefined && x !== false).map(x => (x instanceof Node ? x : String(x))));
  return e;
}
const number = n => Number(n).toLocaleString('en');
const plural = (n, one, many = one + 's') => `${number(n)} ${n === 1 ? one : many}`;
const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

/** A long list that only draws the rows you can see. So 100,000 rows are as quick as 20. */
class Rows {
  constructor(box, height, draw) {
    this.box = box; this.height = height; this.draw = draw; this.count = 0;
    this.inner = h('div', { class: 'inner' }); box.replaceChildren(this.inner);
    box.addEventListener('scroll', () => this.paint(), { passive: true });
  }
  set(count) { this.count = count; this.inner.style.height = count * this.height + 'px'; this.paint(); }
  paint() {
    const from = Math.max(0, Math.floor(this.box.scrollTop / this.height) - 6), to = Math.min(this.count, from + Math.ceil((this.box.clientHeight || 600) / this.height) + 12), out = [];
    for (let i = from; i < to; i++) { const r = this.draw(i); if (r) { r.style.top = i * this.height + 'px'; out.push(r); } }
    this.inner.replaceChildren(...out);
    if (this.seen) this.seen(from, to);
  }
  show(i, middle) {
    const { box, height } = this, y = i * height, high = box.clientHeight;
    if (y < box.scrollTop + height * 2 || y > box.scrollTop + high - height * 3) box.scrollTop = middle ? y - high / 2.4 : y < box.scrollTop + height * 2 ? y - height * 3 : y - high + height * 4;
  }
}

// How the code of a language looks: its own words, its comments, and texts that go over many lines
const C_WORDS = 'if else for while do return switch case break continue goto struct union enum static const sizeof typedef extern inline volatile register int char long short void double float unsigned signed bool _Bool NULL true false default', JAVA_WORDS = 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new null package private protected public record return sealed short static super switch synchronized this throw throws transient true false try var void volatile while yield permits';
const look = (words, line, long) => ({ words: new Set(words.split(' ')), line, long });
const LOOKS = [
  [/\.(cc|cpp|cxx|c\+\+|C|hh|hpp|hxx)$/, look(C_WORDS + ' class public private protected virtual override final template typename namespace using new delete this auto nullptr try catch throw constexpr explicit friend mutable noexcept operator', '//', { '/*': '*/' })],
  [/\.pyw?$/, look('False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield self', '#', { '"""': '"""', "'''": "'''" })],
  [/\.[cm]?js$/, look('async await break case catch class const continue debugger default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while with yield', '//', { '/*': '*/', '`': '`' })],
  [/\.[cm]?ts$/, look('abstract any as async await boolean break case catch class const continue declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let namespace never new null number object of private protected public readonly return satisfies set static string super switch symbol this throw true try type typeof undefined unknown var void while with yield', '//', { '/*': '*/', '`': '`' })],
  [/\.java$/, look(JAVA_WORDS, '//', { '/*': '*/', '"""': '"""' })],
  [/./, look(C_WORDS, '//', { '/*': '*/' })],
];
const lookOf = file => LOOKS.find(([ending]) => ending.test(file || '.c'))[1];
let NOTHING = 'NULL';                                           // how the language of this run writes "no object"

const TOKEN = /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|(?<=(?:^|[=(,:!&|?{}[;]|return)\s*)\/(?![*/])(?:[^\\/[]|\\.|\[(?:[^\]\\]|\\.)*\])+\/[a-z]*)|(\d[\w.]*)|([\p{L}_$][\p{L}\p{N}_$]*)/yu;
/** Cuts one line into [colour, text]. open: the sign that ends the comment or the text in which this line begins, or ''. Gives back the same for the next line. */
function cutLine(text, look, open, put) {
  let p = 0, plain = 0;
  const end = () => { if (p > plain) put('', text.slice(plain, p)); };
  while (p < text.length || open) {
    if (open) {
      const e = text.indexOf(open, p), to = e < 0 ? text.length : e + open.length;
      if (to > p) put(open === '*/' ? 'c' : 's', text.slice(p, to));
      p = plain = to;
      if (e < 0) return open;
      open = '';
      continue;
    }
    const long = Object.keys(look.long).find(k => text.startsWith(k, p));
    if (long) { end(); const e = text.indexOf(look.long[long], p + long.length), to = e < 0 ? text.length : e + look.long[long].length; put(long === '/*' ? 'c' : 's', text.slice(p, to)); p = plain = to; if (e < 0) return look.long[long]; continue; }
    if (text.startsWith(look.line, p)) { end(); put('c', text.slice(p)); return ''; }
    if (text[p] === '#' && look.line === '//' && !text.slice(0, p).trim()) { const m = /#\s*\w+/.exec(text.slice(p)); if (m) { end(); put('c', m[0]); p = plain = p + m[0].length; continue; } }
    TOKEN.lastIndex = p;
    const m = TOKEN.exec(text);
    if (!m) { p++; continue; }
    end();
    p = plain = TOKEN.lastIndex;
    put(m[1] ? 's' : m[2] ? 'n' : look.words.has(m[3]) ? 'k' : text[p] === '(' ? 'f' : 'id', m[0]);
  }
  end();
  return '';
}
const paint = (text, look, open) => { const out = []; cutLine(text, look, open || '', (c, t) => out.push(c ? h('span', { class: c }, t) : t)); return out; };
/** Which lines begin inside a comment or a long text? line -> the sign that ends it */
function comments(lines, look) { const out = new Map(); let open = ''; lines.forEach((t, i) => { if (open) out.set(i, open); open = cutLine(t, look, open, () => {}); }); return out; }
