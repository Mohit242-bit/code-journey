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

const KEYS = new Set('if else for while do return switch case break continue goto struct union enum static const sizeof typedef extern inline volatile register int char long short void double float unsigned signed bool _Bool NULL true false default'.split(' '));
// Colours a line of C. `open`: does the line begin inside a comment?
function paint(text, open) {
  const out = [], put = (c, t) => out.push(c ? h('span', { class: c }, t) : t);
  let p = 0;
  if (open) { const e = text.indexOf('*/'); if (e < 0) return [h('span', { class: 'c' }, text)]; put('c', text.slice(0, e + 2)); p = e + 2; }
  const r = /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\/\*.*?(?:\*\/|$)|\/\/.*|^\s*#\s*\w+)|\b(\d[\w.]*)\b|([A-Za-z_]\w*)/g;
  r.lastIndex = p;
  for (let m; (m = r.exec(text));) {
    if (m.index > p) put('', text.slice(p, m.index));
    p = r.lastIndex;
    if (m[1]) put('s', m[0]); else if (m[2]) put('c', m[0]); else if (m[3]) put('n', m[0]); else if (KEYS.has(m[4])) put('k', m[0]); else out.push(h('span', { class: text[p] === '(' ? 'f' : 'id' }, m[0]));
  }
  if (p < text.length) put('', text.slice(p));
  return out;
}
// Which lines begin inside a comment?
function comments(lines) { const out = new Set(); let open = false; lines.forEach((t, i) => { if (open) out.add(i); const bare = t.replace(/"(?:[^"\\]|\\.)*"/g, '""'); let p = 0; for (;;) { if (open) { const e = bare.indexOf('*/', p); if (e < 0) break; open = false; p = e + 2; } else { const a = bare.indexOf('/*', p), l = bare.indexOf('//', p); if (a < 0 || (l >= 0 && l < a)) break; open = true; p = a + 2; } } }); return out; }
