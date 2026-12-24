'use strict';
// Reads the text of one JavaScript file as a tree, and puts a small call around every value and every line, for example
//   total += price            ->   _cj_s(7);total = _cj_w(9, _cj_e(8, _cj_v(10, total) + (_cj_v(11, price))))
// Every call gives back what it gets, so the program does the same as always. No line moves to another line number.
// What the calls do: record.js. What the places (sites) mean: engine/tape/read.js.

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const text = JSON.stringify, WORD = /[\w$]/;

class Scope {
  constructor(kind, site, up) { this.kind = kind; this.site = site; this.up = up; this.names = new Map(); this.loop = 0; this.mark = false; this.sleeps = false; this.bare = false; }
  get home() { let s = this; while (s.kind === 'block' || s.kind === 'class') s = s.up; return s; }      // the function (or the file) around it
}

/** All nodes that stand directly in this one */
function kidsOf(n) {
  const out = [];
  for (const key in n) { const v = n[key]; if (!v || typeof v !== 'object' || key === 'regex') continue; if (Array.isArray(v)) { for (const x of v) if (x && x.type) out.push(x); } else if (v.type) out.push(v); }
  return out.sort((a, b) => a.start - b.start);
}
const bare = n => { while (n && n.type === 'ParenthesizedExpression') n = n.expression; return n; };
const isFunction = n => { n = bare(n); return !!n && (FUNCTIONS.has(n.type) || n.type === 'ClassExpression'); };
const isUnnamed = n => isFunction(n) && !bare(n).id;            // const f = () => …: the function gets the name f, but only if it stands there directly

/** The names in a pattern like { a, b: [c, ...d] }: [{ node, path, rest, normal }]. path: how to get there */
function namesIn(n, path = [], out = [], rest = false) {
  if (!n) return out;
  switch (n.type) {
    case 'Identifier': out.push({ node: n, path, rest }); break;
    case 'MemberExpression': out.push({ node: n, path, rest }); break;
    case 'ParenthesizedExpression': namesIn(n.expression, path, out, rest); break;
    case 'AssignmentPattern': { const from = out.length; namesIn(n.left, path, out, rest); for (const x of out.slice(from)) x.normal = n.right; break; }
    case 'RestElement': namesIn(n.argument, path, out, true); break;
    case 'ArrayPattern': n.elements.forEach((e, i) => namesIn(e, [...path, e && e.type === 'RestElement' ? '...' + i : i], out)); break;
    case 'ObjectPattern': for (const p of n.properties) if (p.type === 'RestElement') namesIn(p.argument, [...path, '...'], out, true); else namesIn(p.value, [...path, p.computed ? null : String(p.key.name === undefined ? p.key.value : p.key.name)], out); break;
    default:
  }
  return out;
}

class Change {
  /** @param {any} acorn  the reader that comes with Node.js  @param {{next: () => number, raw: (x: any) => string, globals: Set<string>, info: any[]}} o  what record.js gives us */
  constructor(acorn, source, file, name, isModule, o) {
    this.src = source; this.file = file; this.name = name; this.isModule = isModule; this.o = o;
    this.sites = []; this.starts = [0]; this.up = 0; this.scope = null; this.quiet = 0; this.loops = []; this.byId = new Map(); this.hint = '';
    this.added = o.added || [];                                  // letters that nobody wrote, see types.js
    const wrote = this.added.length ? o.wrote : source;
    for (let i = wrote.indexOf('\n'); i >= 0; i = wrote.indexOf('\n', i + 1)) this.starts.push(i + 1);
    this.tree = acorn.parse(source, { ecmaVersion: 'latest', sourceType: isModule ? 'module' : 'script', allowReturnOutsideFunction: !isModule, allowHashBang: true, allowAwaitOutsideFunction: isModule, preserveParens: true });
  }

  // ---------------------------------------------------------------- places

  /** Where does this stand in the text of the person? */
  real(at, isEnd) {
    let less = 0;
    for (const a of this.added) {
      if (isEnd ? at <= a.at : at < a.at) break;
      if (isEnd ? at <= a.at + a.size : at < a.at + a.size) return isEnd ? a.to : a.from;
      less += a.size;
    }
    return at - less;
  }
  place(at, isEnd = false) { if (this.added.length) at = this.real(at, isEnd); let lo = 0, hi = this.starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.starts[m] <= at) lo = m + 1; else hi = m; } return [lo, at - this.starts[lo - 1]]; }
  site(n, kind, name = '', more = {}) {
    const id = this.o.next(), [line, col] = this.place(n.start), [endLine, endCol] = this.place(n.end, true), s = [id, this.up, this.file, line, col, endLine, endCol, kind, name, more];
    this.sites.push(s); this.byId.set(id, s);
    if (more.set || kind === 'function' || kind === 'module' || kind === 'class') this.o.info[id] = { name, kind, file: this.file, scope: more.scope, owner: more.owner, params: more.params };
    return id;
  }
  more(k, what) { Object.assign(this.byId.get(k)[9], what); }
  under(k, f) { const old = this.up; this.up = k; try { return f(); } finally { this.up = old; } }
  sub(k, n) { return this.under(k, () => this.expr(n)); }
  /** The source text from a to b, with some pieces exchanged: [[from, to, new text]] */
  cut(a, b, parts) {
    let out = '', at = a;
    for (const [s, e, t] of parts.sort((x, y) => x[0] - y[0] || x[1] - y[1])) { const gap = this.src.slice(at, s); out += gap + (WORD.test(t[0]) && WORD.test((gap || out).slice(-1)) ? ' ' : '') + t; at = Math.max(at, e); }
    return out + this.src.slice(at, b);
  }
  lines(a, b) { return this.src.slice(a, b).replace(/[^\n]+/g, ''); }      // only the ends of the lines, so that everything after it keeps its line number
  /** (f)(x): the brackets around f are left out, but not the ends of the lines in them */
  inner(n, c, t) { return this.lines(n.start, c.start) + t + this.lines(c.end, n.end); }
  /** obj[key]: from the end of obj to the end */
  key(n, t) { return `${this.lines(n.object.end, n.property.start)}[${t}${this.lines(n.property.end, n.end)}]`; }
  /** The next place that is not a space or a comment */
  skip(at) {
    for (;;) {
      if (/\s/.test(this.src[at])) at++;
      else if (this.src.startsWith('//', at)) { at = this.src.indexOf('\n', at); if (at < 0) return this.src.length; } else if (this.src.startsWith('/*', at)) at = this.src.indexOf('*/', at) + 2; else return at;
    }
  }

  // ---------------------------------------------------------------- names

  block(f, loop) { const s = new Scope('block', 0, this.scope); s.loop = loop || this.scope.loop; this.scope = s; try { return f(s); } finally { this.scope = s.up; } }
  /** A new variable. If an outer block of the same function has the same name, this one is called "x (line 12)", so that nobody mixes them up */
  declare(n, scope = this.scope) {
    const name = n.name;
    if (scope.names.has(name)) return;
    let shown = name;
    if (scope.kind === 'block') for (let s = scope.up; s; s = s.up) { if (s.names.has(name)) { shown = `${name} (line ${this.place(n.start)[0]})`; break; } if (s.kind !== 'block' && s.kind !== 'class') break; }
    scope.names.set(name, shown);
  }
  /** Which variable is it? { scope: 'l' of this function, 'g' of the file, 'f' of a function around it; owner; loop: every round of this loop has its own one } */
  where(name) {
    const mine = this.scope.home;
    for (let s = this.scope; s; s = s.up) {
      if (!s.names.has(name)) { if (name === 'this' && s.kind === 'field') return { scope: 'x' }; continue; }
      const h = s.home, shown = s.names.get(name), out = { scope: h.kind === 'module' ? 'g' : h === mine ? 'l' : 'f', owner: h.site };
      if (h !== mine && s.loop) out.loop = s.loop;
      if (shown !== name) out.shown = shown;
      return out;
    }
    return { scope: 'g', free: 1 };
  }
  nameSite(n, name = n.name, more = {}) { const w = this.where(name), shown = w.shown || name; delete w.shown; return this.site(n, 'name', shown, { ...more, ...w }); }
  /** let, const, class and functions of this list of lines */
  lexical(list, scope = this.scope) {
    for (let n of list) {
      if (!n) continue;
      while (n.type === 'LabeledStatement') n = n.body;
      if (n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration') n = n.declaration;
      if (!n) continue;
      if (n.type === 'VariableDeclaration' && n.kind !== 'var') for (const d of n.declarations) for (const x of namesIn(d.id)) this.declare(x.node, scope);
      if ((n.type === 'ClassDeclaration' || n.type === 'FunctionDeclaration') && n.id) this.declare(n.id, scope);
      if (n.type === 'ImportDeclaration') for (const s of n.specifiers) this.declare(s.local, scope);
    }
  }
  /** var belongs to the whole function, wherever it stands */
  hoist(n, scope) {
    if (!n || FUNCTIONS.has(n.type) || n.type === 'ClassDeclaration' || n.type === 'ClassExpression') return;
    if (n.type === 'VariableDeclaration' && n.kind === 'var') for (const d of n.declarations) for (const x of namesIn(d.id)) if (!scope.names.has(x.node.name)) scope.names.set(x.node.name, x.node.name);
    for (const k of kidsOf(n)) this.hoist(k, scope);
  }
  /** Is there an await or a yield of its own? */
  sleeps(n) { return kidsOf(n).some(k => k.type === 'AwaitExpression' || k.type === 'YieldExpression' || (k.type === 'ForOfStatement' && k.await) || (!FUNCTIONS.has(k.type) && k.type !== 'PropertyDefinition' && this.sleeps(k))); }
  uses(n, what) { return kidsOf(n).some(k => what(k) || ((!FUNCTIONS.has(k.type) || k.type === 'ArrowFunctionExpression') && k.type !== 'PropertyDefinition' && k.type !== 'StaticBlock' && this.uses(k, what))); }
  me() { return '_cj_me' + this.scope.home.site; }
  hasMe() { const h = this.scope.home; return h.kind === 'function' || (h.kind === 'module' && this.isModule); }
  outer() { let s = this.scope.home; while (s.kind === 'field') s = s.up.home; return s.kind === 'function' && !this.quiet ? '_cj_me' + s.site : s.kind === 'function' ? this.outerOf(s) : '0'; }
  outerOf(s) { let u = s.up.home; while (u.kind === 'field') u = u.up.home; return u.kind === 'function' ? '_cj_me' + u.site : '0'; }

  // ---------------------------------------------------------------- expressions: [new text, number of the place]

  expr(n) {
    if (!n) return ['', 0];
    if (this.quiet && !FUNCTIONS.has(n.type) && !/^Class/.test(n.type)) return this.plain(n);
    const f = this['x_' + n.type] || this.x_other, hint = this.hint;
    if (!isFunction(n)) this.hint = '';                        // only a function that stands here directly gets the name
    try { return f.call(this, n); } finally { this.hint = hint; }
  }
  /** Nothing is noted here. Only functions inside are changed: they run later */
  plain(n) { return [this.cut(n.start, n.end, (n.shorthand ? [n.value] : kidsOf(n)).map(k => [k.start, k.end, this.expr(k)[0]])), 0]; }
  x_other(n) { const k = this.site(n, 'other', n.type); return [this.src.slice(n.start, n.end), k]; }
  x_ParenthesizedExpression(n) { const [t, k] = this.expr(n.expression); return [this.cut(n.start, n.end, [[n.expression.start, n.expression.end, t]]), k]; }
  x_Literal(n) {
    const v = n.value;
    return [this.src.slice(n.start, n.end), this.site(n, 'const', '', { value: n.regex ? 'r' + text(`/${n.regex.pattern}/${n.regex.flags}`) : n.bigint ? 'r' + text(n.bigint + 'n') : this.o.raw(v) })];
  }
  x_Identifier(n) {
    const free = this.where(n.name).free;
    if (free && (n.name === 'undefined' || n.name === 'NaN' || n.name === 'Infinity')) return [n.name, this.site(n, 'const', '', { value: { undefined: 'U', NaN: 'fNaN', Infinity: 'fInfinity' }[n.name] })];
    const k = this.nameSite(n);
    return [free && this.o.globals.has(n.name) ? n.name : `_cj_v(${k},${n.name})`, k];
  }
  x_ThisExpression(n) { const k = this.nameSite(n, 'this'); return [`_cj_v(${k},this)`, k]; }
  x_TemplateLiteral(n) {
    if (!n.expressions.length) return [this.src.slice(n.start, n.end), this.site(n, 'const', '', { value: this.o.raw(n.quasis[0].value.cooked) })];
    const k = this.site(n, 'text'), parts = [], cuts = n.expressions.map(e => { const [t, p] = this.sub(k, e); parts.push(p); return [e.start, e.end, t]; });
    this.more(k, { parts });
    return [`_cj_e(${k},${this.cut(n.start, n.end, cuts)})`, k];
  }
  x_TaggedTemplateExpression(n) {
    const c = bare(n.tag), k = this.site(n, 'call', this.words(c)), args = [];
    const [f, of, method] = this.callee(c, k);
    const cuts = n.quasi.expressions.map(e => { const [t, p] = this.sub(k, e); args.push(['', p]); return [e.start, e.end, t]; });
    this.more(k, { of, args, method });
    return [`_cj_r(${k},${f}${this.lines(n.tag.end, n.quasi.start)}${this.cut(n.quasi.start, n.quasi.end, cuts)})`, k];
  }
  x_ArrayExpression(n) {
    const k = this.site(n, 'build', 'list'), parts = [], cuts = n.elements.map(e => {
      if (!e) { parts.push(0); return null; }
      if (e.type === 'SpreadElement') { const [t, p] = this.sub(k, e.argument); parts.push(0); this.more(k, { spread: [...(this.byId.get(k)[9].spread || []), p] }); return [e.argument.start, e.argument.end, `_cj_may(${this.about(e.argument, 1)},${t})`]; }
      const [t, p] = this.sub(k, e); parts.push(p); return [e.start, e.end, t];
    }).filter(Boolean);
    this.more(k, { parts });
    return [`_cj_n(${k},${this.cut(n.start, n.end, cuts)})`, k];
  }
  x_ObjectExpression(n) {
    const k = this.site(n, 'build', 'object'), names = [], keys = [], parts = [], cuts = [];
    for (const p of n.properties) {
      if (p.type === 'SpreadElement') { const [t, s] = this.sub(k, p.argument); names.push('...'); keys.push(0); parts.push(s); cuts.push([p.argument.start, p.argument.end, t]); continue; }
      const name = p.computed ? null : String(p.key.name === undefined ? p.key.value : p.key.name);
      if (p.computed) { const [t, s] = this.sub(k, p.key); keys.push(s); cuts.push([p.key.start, p.key.end, t]); } else keys.push(0);
      names.push(name);
      if (p.kind !== 'init' || p.method) { parts.push(0); cuts.push([p.value.start, p.value.end, this.under(k, () => this.fn(p.value, name || 'method', { method: true, whole: p }))]); continue; }
      const [t, s] = this.named(name, () => this.sub(k, p.value));
      parts.push(s); cuts.push([p.value.start, p.value.end, p.shorthand ? `${p.key.name}:${t}` : t]);
    }
    this.more(k, { names, keys, parts });
    // { a } is short for { a: a }. There both have the same place in the text
    return [`_cj_n(${k},${this.cut(n.start, n.end, cuts)})`, k];
  }
  named(name, f) { const old = this.hint; this.hint = name || ''; try { return f(); } finally { this.hint = old; } }

  x_MemberExpression(n) {
    if (n.object.type === 'Super') { const k = this.site(n, 'other', 'super'), t = n.computed ? this.cut(n.start, n.end, [[n.property.start, n.property.end, this.sub(k, n.property)[0]]]) : this.src.slice(n.start, n.end); return [`_cj_e(${k},${t})`, k]; }
    const k = this.site(n, n.computed ? 'item' : 'attr', n.computed ? '' : this.keyName(n.property)), [o, of] = this.sub(k, n.object);
    return [this.read(n, k, o, of), k];
  }
  keyName(p) { return p.type === 'PrivateIdentifier' ? '#' + p.name : p.name; }
  // obj.name -> _cj_a(5,"name",_cj_o(obj).name)      obj[key] -> _cj_i(5,_cj_o(obj)[_cj_x(key)])
  read(n, k, o, of) {
    if (n.computed) { const [t, key] = this.sub(k, n.property); this.more(k, { of, key }); return `_cj_i(${k},_cj_o(${o})${this.key(n, `_cj_x(${t})`)})`; }
    this.more(k, { of });
    return `_cj_a(${k},${text(this.keyName(n.property))},_cj_o(${o})${this.lines(n.object.end, n.property.start)}.${this.keyName(n.property)})`;
  }

  // ---- calls
  words(f) { f = bare(f); return !f ? '' : f.type === 'Identifier' ? f.name : f.type === 'MemberExpression' ? (f.computed ? (bare(f.property).type === 'Literal' ? String(bare(f.property).value) : '') : this.keyName(f.property)) : f.type === 'Super' ? 'super' : f.type === 'ChainExpression' ? this.words(f.expression) : ''; }
  /** The function before the brackets: [text, place of the thing it belongs to, is it obj.method?] */
  callee(c, k) {
    if (c.type === 'MemberExpression' && c.object.type === 'Super') return [`_cj_c(${k},${c.computed ? this.cut(c.start, c.end, [[c.property.start, c.property.end, this.sub(k, c.property)[0]]]) : this.src.slice(c.start, c.end)}).call`, 0, 0, 'this'];
    if (c.type === 'MemberExpression') { const [o, of] = this.sub(k, c.object); return [this.method(c, k, o), of, 1]; }
    this.o.info[k] = this.o.info[k] || { said: this.said(c) };
    if (c.type === 'Identifier') { const of = this.o.info[k].of = this.under(k, () => this.nameSite(c)); return [`_cj_c(${k},${c.name})`, of, 0]; }
    const [t, of] = this.sub(k, c);
    return [`_cj_c(${k},${t})`, of, 0];
  }
  method(c, k, o) {
    this.o.info[k] = { said: this.said(c) };
    if (c.computed) { const t = this.sub(k, c.property)[0]; return `_cj_mk(${k},${o}${this.lines(c.object.end, c.property.start)},${t}${this.lines(c.property.end, c.end)})[_cj_key()]`; }
    const name = this.keyName(c.property), gap = this.lines(c.object.end, c.property.start);
    return name[0] === '#' ? `_cj_mp(${k},${o})${gap}.${name}` : `_cj_m(${k},${text(name)},${o})${gap}.${name}`;
  }
  args(n, k, first) {
    const list = [], open = this.open(n), cuts = n.arguments.map(a => {
      if (a.type === 'SpreadElement') { const [t, s] = this.sub(k, a.argument); list.push(['*', s]); return [a.argument.start, a.argument.end, `_cj_may(${this.about(a.argument, 2)},${t})`]; }
      const [t, s] = this.named('', () => this.sub(k, a)); list.push(['', s]); return [a.start, a.end, t];
    });
    return [`${this.lines(n.callee.end, open)}(${first || ''}${first && cuts.length ? ',' : ''}${cuts.length ? this.cut(open + 1, n.end - 1, cuts) : this.lines(open, n.end)})`, list];
  }
  open(n) { let at = this.skip(n.callee.end); if (this.src.startsWith('?.', at)) at = this.skip(at + 2); return at; }
  x_CallExpression(n) {
    const c = bare(n.callee), k = this.site(n, 'call', this.words(c));
    if (c.type === 'Super') {
      const [a, args] = this.args(n, k), t = this.under(k, () => this.nameSite(n, 'this', { set: 1 }));
      this.more(k, { args, method: 0 });
      return [`_cj_su(${t},_cj_r(${k},(_cj_cs(${k},${this.classSite || 0}),super${a})))`, k];
    }
    if (c.type === 'Identifier' && c.name === 'eval') { const [a, args] = this.args(n, k); this.more(k, { args }); return [`_cj_e(${k},eval${a})`, k]; }
    const [f, of, method, first] = this.callee(c, k), [a, args] = this.args(n, k, first);
    this.more(k, { of, args, method });
    return [`_cj_r(${k},${this.inner(n.callee, c, f)}${a})`, k];
  }
  x_NewExpression(n) {
    const c = bare(n.callee), k = this.site(n, 'call', this.words(c)), of = c.type === 'Identifier' ? this.under(k, () => this.nameSite(c)) : 0, [f, q] = of ? [c.name, of] : this.sub(k, c), t = this.inner({ start: n.start, end: n.callee.end }, c, f);
    this.o.info[k] = { said: this.said(c) };
    const has = this.src[n.end - 1] === ')' && n.end > n.callee.end, [a, args] = has ? this.args(n, k) : ['()', []];
    this.more(k, { of: q, args, method: 0, new: 1 });
    return [`_cj_r(${k},new (_cj_nw(${k},${t}))${a})`, k];
  }
  x_ImportExpression(n) { const k = this.site(n, 'other', 'import'); return [`_cj_e(${k},${this.cut(n.start, n.end, [[n.source.start, n.source.end, this.sub(k, n.source)[0]]])})`, k]; }

  // a?.b.c(d): if a is nothing, then the whole rest is left out. So the rest stands behind a question: (_cj_nil(a) ? undefined : …)
  x_ChainExpression(n) { const old = this.top; this.top = 0; try { return this.chain(n.expression, (t, k) => [t, k]); } finally { this.top = old; } }
  chain(n, go) {
    const c = n.type === 'CallExpression' ? n.callee : null;
    if (n.type === 'MemberExpression' && n.object.type !== 'Super') {
      const k = this.site(n, n.computed ? 'item' : 'attr', n.computed ? '' : this.keyName(n.property)), top = this.top = this.top || k;
      return this.under(k, () => this.chain(n.object, (o, of) => this.maybe(n.optional, o, top, base => go(this.read(n, k, base, of), k))));
    }
    if (c && c.type === 'MemberExpression' && c.object.type !== 'Super') {
      const k = this.site(n, 'call', this.words(c)), top = this.top = this.top || k;
      return this.under(k, () => this.chain(c.object, (o, of) => this.maybe(c.optional, o, top, base => {
        const rest = f => { const [a, args] = this.args(n, k, n.optional ? '_cj_it2()' : ''); this.more(k, { of, args, method: 1 }); return go(`_cj_r(${k},${f}${a})`, k); };
        if (!n.optional) return rest(this.method(c, k, base));
        this.o.info[k] = { said: this.said(c) };
        const key = c.computed ? this.key(c, this.sub(k, c.property)[0]) : `${this.lines(c.object.end, c.end)}.${this.keyName(c.property)}`, [t, q] = rest(`_cj_c(${k},_cj_it()).call`);
        return [`(_cj_nil2(_cj_keep(${base})${key})?_cj_un(${top}):${t})`, q];
      })));
    }
    if (c && c.type !== 'Super' && c.type !== 'MemberExpression') {
      const k = this.site(n, 'call', this.words(c)), top = this.top = this.top || k;
      this.o.info[k] = { said: this.said(c) };
      return this.under(k, () => this.chain(c, (f, of) => this.maybe(n.optional, f, top, base => { const [a, args] = this.args(n, k); this.more(k, { of, args, method: 0 }); return go(`_cj_r(${k},_cj_c(${k},${base})${a})`, k); })));
    }
    return go(...this.expr(n));
  }
  maybe(optional, t, top, f) { if (!optional) return f(t); const [r, k] = f('_cj_it()'); return [`(_cj_nil(${t})?_cj_un(${top}):${r})`, k]; }

  // ---- calculations
  two(n, kind, name) {
    const k = this.site(n, kind, name), cuts = [], parts = [n.left, n.right].map(q => { if (q.type === 'PrivateIdentifier') return 0; const [t, p] = this.sub(k, q); cuts.push([q.start, q.end, t]); return p; });
    this.more(k, { parts });
    return [`_cj_e(${k},${this.cut(n.start, n.end, cuts)})`, k];
  }
  x_BinaryExpression(n) { return this.two(n, /^([=!]==?|[<>]=?|in|instanceof)$/.test(n.operator) ? 'compare' : 'math', n.operator); }
  x_LogicalExpression(n) { return this.two(n, n.operator === '&&' ? 'and' : 'or', n.operator); }
  x_UnaryExpression(n) {
    const a = bare(n.argument);
    if ((n.operator === '-' || n.operator === '+') && a.type === 'Literal' && typeof a.value === 'number') return [this.src.slice(n.start, n.end), this.site(n, 'const', '', { value: this.o.raw(n.operator === '-' ? -a.value : a.value) })];
    const k = this.site(n, n.operator === '!' ? 'not' : 'math', n.operator === '!' ? '' : n.operator);
    if (n.operator === 'delete') return [this.remove(a, k, n), k];
    if (n.operator === 'typeof' && a.type === 'Identifier' && this.where(a.name).free) return [`_cj_e(${k},${this.src.slice(n.start, n.end)})`, k];
    const [t, p] = this.sub(k, n.argument);
    this.more(k, { parts: [p] });
    return [`_cj_e(${k},${this.cut(n.start, n.end, [[n.argument.start, n.argument.end, t]])})`, k];
  }
  remove(a, k, n) {
    if (a.type !== 'MemberExpression' || a.object.type === 'Super') return this.src.slice(n.start, n.end);
    const [t] = this.sub(k, a.object), key = a.computed ? this.key(a, `_cj_x(${this.sub(k, a.property)[0]})`) : `${this.lines(a.object.end, a.end)}.${this.keyName(a.property)}`;
    this.o.info[k] = { member: a.computed ? null : this.keyName(a.property) };
    return `_cj_q${a.computed ? 'k' : ''}(${k},delete _cj_o(${t})${key})`;
  }
  x_ConditionalExpression(n) {
    const k = this.site(n, 'choice'), [t, test] = this.sub(k, n.test), [a, p] = this.sub(k, n.consequent), [b, q] = this.sub(k, n.alternate);
    this.more(k, { test, parts: [p, q] });
    return [`_cj_e(${k},${this.cut(n.start, n.end, [[n.test.start, n.test.end, `_cj_t(${test},${t})`], [n.consequent.start, n.consequent.end, a], [n.alternate.start, n.alternate.end, b]])})`, k];
  }
  x_SequenceExpression(n) {
    const k = this.site(n, 'walrus'), all = n.expressions.map(e => this.sub(k, e));
    this.more(k, { parts: [all[all.length - 1][1]] });
    return [`_cj_e(${k},(${this.cut(n.start, n.end, n.expressions.map((e, i) => [e.start, e.end, all[i][0]]))}))`, k];
  }
  x_AwaitExpression(n) {
    const k = this.site(n, 'await'), [t, p] = this.sub(k, n.argument);
    this.more(k, { parts: [p] });
    return [`_cj_z(${k},${this.me()},await _cj_aw(${this.me()},${this.lines(n.start, n.argument.start)}${t}))`, k];
  }
  x_YieldExpression(n) {
    const k = this.site(n, n.delegate ? 'await' : 'yield'), [t, p] = n.argument ? this.sub(k, n.argument) : ['undefined', 0];
    this.more(k, { parts: [p] });
    return [`_cj_z(${k},${this.me()},${n.delegate ? 'yield* _cj_yd' : 'yield _cj_y'}(${k},${this.me()},${t}))`, k];
  }
  x_FunctionExpression(n) { const t = this.fn(n, (n.id && n.id.name) || this.hint || 'lambda'); return [t, this.last]; }
  x_ArrowFunctionExpression(n) { return this.x_FunctionExpression(n); }
  x_ClassExpression(n) { const t = this.cls(n); return [t, this.last]; }

  // ---- giving values
  x_AssignmentExpression(n) {
    if (n.operator === '=' && isUnnamed(n.right) && bare(n.left).type === 'Identifier') { const [t] = this.named(bare(n.left).name, () => this.expr(n.right)); return [this.cut(n.start, n.end, [[n.right.start, n.right.end, t]]), 0]; }
    const k = this.site(n, 'walrus'), [t, v] = this.under(k, () => this.assign(n));
    this.more(k, { parts: [v] });
    return [`_cj_e(${k},(${t}))`, k];
  }
  /** x = …, x += …, obj.a = …, [a, b] = …   Gives [new text, the place of the value] */
  assign(n) {
    const left = bare(n.left), op = n.operator;
    if (op === '=') {
      if (left.type === 'ObjectPattern' || left.type === 'ArrayPattern') {
        const [t, v] = this.expr(n.right), after = [], p = this.pattern(left, v, after);
        return [`_cj_fst(${p}${this.gap(n)}=${this.checked(left, n.right, t, 4)}${after.map(a => ',' + a).join('')})`, v];
      }
      const [t, v] = this.named(this.words(left).replace(/^exports$/, ''), () => this.expr(n.right)), [a, b] = this.target(left, v);
      if (left.type === 'Identifier') return [isUnnamed(n.right) ? `${left.name}=${t}` : `${left.name}${this.gap(n)}=${a}${t}${b}`, v];
      if (left.type === 'MemberExpression' && !left.computed && isUnnamed(n.right)) { const name = this.src.slice(left.start, left.end); this.o.made(this.keyName(left.property), /^[\w$.]+$/.test(name) ? name.replace(/^this\./, '') : this.keyName(left.property)); }
      return [`${a}${this.gap(n)}=${t}${b}`, v];
    }
    const logic = /^(&&|\|\||\?\?)=$/.test(op), m = this.site(n, logic ? (op === '&&=' ? 'and' : 'or') : 'math', op.slice(0, -1)), old = this.under(m, () => this.oldOf(left)), [t, v] = this.sub(m, n.right), [a, b] = this.target(left, logic ? v : m, old);
    this.more(m, { parts: [old, v], augment: 1 });
    if (left.type !== 'Identifier') return [`${a}${this.gap(n)}${op}(${t})${b}`, m];
    if (logic) return [`(_cj_v(${old},${left.name}),${left.name}${this.gap(n)}${op}${a}${t}${b})`, m];
    return [`${left.name}${this.gap(n)}=${a}_cj_e(${m},_cj_v(${old},${left.name})${op.slice(0, -1)}(${t}))${b}`, m];
  }
  gap(n) { return this.lines(n.left.end, n.right.start); }
  oldOf(left) { return left.type === 'Identifier' ? this.nameSite(left) : left.object.type === 'Super' ? 0 : this.site(left, left.computed ? 'item' : 'attr', left.computed ? '' : this.keyName(left.property)); }
  /** What stands before and after the new value. old: the place that reads the value before it is changed (x += 1) */
  target(t, from, old, more = {}) {
    if (t.type === 'Identifier') { const k = this.nameSite(t, t.name, { from, set: 1, ...more }); return [`_cj_w(${k},`, ')', k]; }
    if (t.type !== 'MemberExpression' || t.object.type === 'Super') return [this.src.slice(t.start, t.end), '', 0];
    const k = this.site(t, t.computed ? 'item' : 'attr', t.computed ? '' : this.keyName(t.property), { from, set: 1, ...more }), [o, of] = this.sub(k, t.object), name = t.computed ? null : this.keyName(t.property);
    this.o.info[k] = { member: name };
    if (old) this.more(old, { of });
    if (!t.computed) { this.more(k, { of }); return [`_cj_q(${k},${old ? `_cj_oo(${old},${text(name)},${o})` : `_cj_o(${o})`}${this.lines(t.object.end, t.end)}.${name}`, ')', k]; }
    const [x, key] = this.sub(k, t.property);
    this.more(k, { of, key });
    if (old) this.more(old, { key });
    return [`_cj_qk(${k},_cj_o(${o})${this.key(t, `${old ? `_cj_xo(${old},` : '_cj_x('}${x})`)}`, ')', k];
  }
  // The left side of [a, b] = … or { a, b } = …   after: what has to be noted when everything has its value
  pattern(p, from, after) {
    const cuts = [], fields = [];
    for (const x of namesIn(p)) {
      const way = this.wayOf(x, from);
      if (x.node.type === 'Identifier') { const [a, b] = this.target(x.node, from, 0, way); after.push(`${a}${x.node.name}${b}`); } else {
        const [a, b, k] = this.target(x.node, from, 0, way);
        if (!k) continue;
        const inner = a.indexOf(',') + 1;                      // _cj_q(5,_cj_o(obj).a: here only the place, and the note comes later
        cuts.push([x.node.start, x.node.end, a.slice(inner)]); fields.unshift(`${a.slice(0, inner)}0${b}`);
      }
    }
    after.unshift(...fields);
    return this.normals(p, cuts);
  }
  /** Where in the value does this name come from? A swap like [a, b] = [b, a] knows it exactly */
  wayOf(x, from) {
    const s = from ? this.byId.get(from) : null, more = {};
    if (s && s[7] === 'build' && s[8] === 'list' && x.path.length === 1 && !x.rest && !s[9].spread && s[9].parts[x.path[0]]) more.from = s[9].parts[x.path[0]]; else if (x.rest) more.rest = from; else if (x.path.length === 1 && typeof x.path[0] === 'number') more.nth = x.path[0]; else more.path = x.path;
    return more;
  }
  // The normal values in a pattern: { size = 3 }
  normals(p, cuts) {
    const go = n => {
      for (const k of kidsOf(n)) {
        if (k.type === 'AssignmentPattern') { cuts.push([k.right.start, k.right.end, this.named(k.left.name || '', () => this.expr(k.right))[0]]); go({ x: k.left }); } else if (k.type === 'Property') { if (k.computed) cuts.push([k.key.start, k.key.end, this.expr(k.key)[0]]); go({ x: k.value }); } else if (/Pattern$|RestElement/.test(k.type)) go(k);
      }
    };
    go(p);
    return this.cut(p.start, p.end, cuts);
  }
  /** const { a } = x: if x is nothing, the program must stop with the same words as always */
  checked(p, from, t, how = 3) { return p.type === 'ArrayPattern' ? `_cj_may(${this.about(from, how)},${t})` : `_cj_ds(${this.about(from, 0, p)},${t})`; }
  about(n, how, p) {
    const k = this.o.next(), first = p && p.properties[0], name = first && first.type === 'Property' && !first.computed && !/^(Assignment|Member)/.test(first.value.type) ? String(first.key.name === undefined ? first.key.value : first.key.name) : null;
    this.o.info[k] = { said: this.said(bare(n)), how, first: name, plain: !!first && first.type === 'Property' && !first.computed && /^(Assignment|Member)/.test(first.value.type) ? first.key.name : null };
    return k;
  }

  x_UpdateExpression(n, unused) {
    const left = bare(n.argument), m = this.site(n, 'math', n.operator[0]), old = this.under(m, () => this.oldOf(left)), one = this.under(m, () => this.site({ start: n.prefix ? n.start : n.end - 2, end: n.prefix ? n.start + 2 : n.end }, 'const', '', { value: 'i1' })), [a, b, t] = this.target(left, m, old);
    this.more(m, { parts: [old, one], augment: 1 });
    if (left.type !== 'Identifier') { if (t) this.o.info[t].step = n.prefix ? 0 : n.operator === '++' ? 1 : -1; return [n.prefix ? this.stepBefore(n.operator, a, b) : `${a}${n.operator}${b}`, n.prefix ? m : old]; }
    if (n.prefix || unused) return [`(_cj_v(${old},${left.name}),${a}_cj_e(${m},${n.operator}${left.name})${b})`, m];
    return [`(_cj_v(${old},${left.name}),_cj_w2(${t},${left.name}${n.operator},${left.name}))`, old];
  }
  stepBefore(op, a, b) { const i = a.indexOf(',') + 1; return `${a.slice(0, i)}${op}${a.slice(i)}${b}`; }       // _cj_q(5, ++_cj_o(obj).a)

  // ---------------------------------------------------------------- how Node.js writes this part of the program in its error messages

  said(n) {
    n = bare(n);
    const IN = '(intermediate value)', p = q => this.said(q);
    switch (n.type) {
      case 'Identifier': return n.name;
      case 'ThisExpression': return 'this';
      case 'Literal': return n.regex ? `/${n.regex.pattern}/${n.regex.flags}` : typeof n.value === 'string' ? `"${n.value}"` : n.bigint ? n.bigint : String(n.value);
      case 'MemberExpression': {
        const o = n.object.type === 'Super' ? IN : p(n.object), q = bare(n.property);
        if (!n.computed) return `${o}${n.optional ? '?.' : '.'}${this.keyName(n.property)}`;
        if (q.type === 'Literal' && typeof q.value === 'string') return `${o}${n.optional ? '?.' : '.'}${q.value}`;
        if (q.type === 'TemplateLiteral' && !q.expressions.length) return `${o}.${q.quasis[0].value.cooked}`;
        return `${o}${n.optional ? '?.' : ''}[${p(q)}]`;
      }
      case 'ChainExpression': return p(n.expression);
      case 'CallExpression': return n.callee.type === 'Super' ? IN : `${p(n.callee)}(...)`;
      case 'BinaryExpression': case 'LogicalExpression': return n.left.type === 'PrivateIdentifier' ? IN : `(${p(n.left)} ${n.operator} ${p(n.right)})`;
      case 'UnaryExpression': return `(${n.operator}${/[a-z]/.test(n.operator) ? ' ' : ''}${p(n.argument)})`;
      case 'UpdateExpression': return n.prefix ? `(${n.operator}${p(n.argument)})` : `(${p(n.argument)}${n.operator})`;
      case 'ConditionalExpression': return IN + IN + IN;
      case 'SequenceExpression': return `(${n.expressions.map(p).join(' , ')})`;
      case 'ArrayExpression': return `[${n.elements.map(e => (e ? (e.type === 'SpreadElement' ? IN : p(e)) : IN)).join(',')}]`;
      case 'ObjectExpression': return `{${n.properties.map(() => IN).join('')}}`;
      case 'AssignmentExpression': return /^\w/.test(this.src[n.left.start]) ? p(n.left) : IN;
      default: return IN;
    }
  }

  // ---------------------------------------------------------------- functions and classes

  /** @param {{method?: boolean, class_?: string, maker?: boolean, derived?: boolean, whole?: any}} o */
  fn(n, name, o = {}) {
    const arrow = n.type === 'ArrowFunctionExpression', short = n.body.type !== 'BlockStatement', outer = this.outer(), all = [], places = [], ways = [];
    n.params.forEach((p, i) => { for (const x of namesIn(p)) { all.push(x); places.push(i); ways.push(x.path.length ? x.path : null); } });
    const usesThis = !arrow && !(o.maker && o.derived) && (o.maker || o.class_ || this.uses(n.body, k => k.type === 'ThisExpression' || k.type === 'Super')), params = [...(usesThis ? ['this'] : []), ...all.map(x => (x.rest ? '...' : '') + x.node.name)];
    const more = { params, class_: o.class_ || '' };
    if (short) more.lambda_ = 1;
    if (ways.some(Boolean)) { more.places = [...(usesThis ? [-1] : []), ...places]; more.ways = [...(usesThis ? [null] : []), ...ways]; }
    if (all.some(x => x.normal)) more.normal = [...(usesThis ? [0] : []), ...all.map(x => (x.normal ? 1 : 0))];      // which parameters have a normal value
    let mark = 0;                                              // made in a loop: then it belongs to one round, and sees the variables of this round
    for (let s = this.scope; s && s.kind !== 'function' && s.kind !== 'module' && s.kind !== 'field'; s = s.up) if (s.loopTop) { mark = s.loop; s.mark = true; break; }
    const k = this.site(n, 'function', name, more), old = { scope: this.scope, quiet: this.quiet, loops: this.loops, up: this.up, hint: this.hint, cls: this.classSite, top: this.top }, s = new Scope('function', k, this.scope);
    this.o.origin(k, this.src, (o.whole || n).start, n.end);
    s.arrow = arrow;
    if (!o.maker) this.classSite = 0;
    if (arrow) this.classSite = old.cls;
    for (const x of all) s.names.set(x.node.name, x.node.name);
    if (!arrow) { s.names.set('this', 'this'); if (this.uses({ a: n.body }, q => q.type === 'Identifier' && q.name === 'arguments')) s.names.set('arguments', 'arguments'); }
    this.scope = s; this.up = k; this.hint = ''; this.loops = []; this.top = 0;
    // the normal values of the parameters are calculated before the function begins
    this.quiet++;
    const cuts = n.params.map(p => [p.start, p.end, this.plainPattern(p)]), defaults = [];
    this.quiet = 0;
    n.params.forEach(p => { if (p.type === 'AssignmentPattern') defaults.push(this.site(p.right, 'const', '', { value: this.constant(p.right) })); });
    if (defaults.length) this.more(k, { defaults });
    this.hoist({ a: n.body }, s);
    if (!short) this.lexical(n.body.body, s);
    s.sleeps = this.sleeps({ a: n.body });
    if (s.sleeps) this.more(k, { sleeps: 1 });
    if (n.async) this.more(k, { async: 1 });
    const values = params.map(p => p.replace(/^\.\.\./, '')), start = `const _cj_me${k}=_cj_in(${k},[${values.join(',')}],${outer}${mark ? `,_cj_i${mark}` : ''});`, me = `_cj_me${k}`;
    if (short) {
      const [t, p] = this.expr(n.body), at = this.arrowEnd(n), body = this.src.slice(at, n.body.start) + t + this.src.slice(n.body.end, n.end);
      this.restore(old); this.last = k;
      return `${this.cut(n.start, at, cuts)}{${start}try{return _cj_b(${p},${body})}catch(_cj_e){throw _cj_xx(_cj_e,${me})}finally{_cj_out(${me})}}`;
    }
    const list = n.body.body, first = list.findIndex(q => !q.directive), from = first < 0 ? list.length : first;
    s.bare = this.twice(n.body);
    const parts = this.list(list.slice(from)), open = from ? list[from - 1].end : n.body.start + 1, body = this.cut(open, n.body.end - 1, parts);
    cuts.push([n.body.start, n.body.end, `${this.src.slice(n.body.start, open)}${from ? ';' : ''}${start}${s.bare ? `${body};_cj_out(${me})` : `try{${body}}catch(_cj_e){throw _cj_xx(_cj_e,${me})}finally{_cj_out(${me})}`}}`]);
    this.restore(old); this.last = k;
    return this.cut(n.start, n.end, cuts);
  }
  restore(o) { this.scope = o.scope; this.quiet = o.quiet; this.loops = o.loops; this.up = o.up; this.hint = o.hint; this.classSite = o.cls; this.top = o.top; }
  arrowEnd(n) { let at = n.params.length ? n.params[n.params.length - 1].end : this.src.indexOf('(', n.start) + 1; while (!this.src.startsWith('=>', at = this.skip(at))) at++; return at + 2; }
  plainPattern(p) { return this.plain(p)[0]; }
  constant(n) { n = bare(n); return n.type === 'Literal' && !n.regex && !n.bigint ? this.o.raw(n.value) : n.type === 'ArrayExpression' && !n.elements.length ? 'r"[]"' : 'r"…"'; }
  // function f() { var x; function x() {} }: old programs do this. Between try { … } it would be a mistake, so there we go without it
  twice(body) {
    const seen = new Set(), vars = new Scope('function', 0, null);
    for (const q of body.body) if (q.type === 'FunctionDeclaration') { if (seen.has(q.id.name)) return true; seen.add(q.id.name); }
    if (!seen.size) return false;
    this.hoist({ a: body }, vars);
    return [...seen].some(x => vars.names.has(x));
  }

  cls(n) {
    const name = (n.id && n.id.name) || this.hint || 'class', base = n.superClass, maker = n.body.body.find(m => m.type === 'MethodDefinition' && m.kind === 'constructor');
    const k = this.site(n, 'class', name, { ctor: maker ? 1 : 0, base: base ? this.src.slice(base.start, base.end).slice(0, 60) : '' }), cuts = [], old = this.classSite;
    this.o.origin(k, this.src, n.start, n.end);
    if (base) cuts.push([base.start, base.end, isFunction(base) || !/^[\w$.]+$/.test(this.src.slice(base.start, base.end)) ? `(${this.sub(k, base)[0]})` : this.src.slice(base.start, base.end)]);
    const s = this.scope = new Scope('class', k, this.scope);
    s.loop = s.up.loop;
    if (n.id && n.type === 'ClassExpression') s.names.set(n.id.name, n.id.name);
    this.under(k, () => {
      for (const m of n.body.body) {
        if (m.computed && m.key) cuts.push([m.key.start, m.key.end, this.expr(m.key)[0]]);
        if (m.type === 'MethodDefinition') { this.classSite = m.kind === 'constructor' ? k : 0; const own = m.computed ? 'method' : m.kind === 'constructor' ? 'constructor' : String(m.key.name === undefined ? m.key.value : this.keyName(m.key)); cuts.push([m.value.start, m.value.end, this.fn(m.value, `${name}.${own}`, { method: true, class_: name, maker: m.kind === 'constructor', derived: !!base, whole: m })]); continue; }
        const f = this.scope = new Scope('field', k, s);
        this.classSite = 0;
        if (m.type === 'StaticBlock') { this.block(() => { this.lexical(m.body); this.hoist({ a: m.body }, this.scope); cuts.push([m.start, m.end, this.cut(m.start, m.end, this.list(m.body))]); }); } else {
          const own = m.computed ? null : m.key.type === 'PrivateIdentifier' ? '#' + m.key.name : String(m.key.name === undefined ? m.key.value : m.key.name), t = this.site(m, 'attr', own || '', { set: 1 });
          if (m.value && isUnnamed(m.value)) cuts.push([m.value.start, m.value.end, this.named(own, () => this.sub(t, m.value))[0]]); else {
            const [v, from] = m.value ? this.sub(t, m.value) : ['undefined', 0], note = `_cj_fi(${t},this,${text(own)},${v})`;
            this.more(t, { from: from || this.under(t, () => this.site(m, 'const', '', { value: 'U' })) });
            cuts.push(m.value ? [m.value.start, m.value.end, note] : [m.key.end, m.key.end, m.computed ? '' : `=${note}`]);
          }
        }
        this.scope = f.up;
      }
    });
    this.scope = s.up; this.classSite = old; this.last = k;
    cuts.push([n.body.start + 1, n.body.start + 1, `static{_cj_k(${k},this)}`]);
    return this.cut(n.start, n.end, cuts);
  }

  // ---------------------------------------------------------------- lines: [before, new text, after]

  /** A list of lines -> the pieces to exchange */
  list(all) { return all.map(n => [n.start, n.end, this.stmt(n).join('')]); }
  stmt(n) { if (this.added.some(a => a.quiet && n.end > a.at && n.end <= a.at + a.size)) return ['', this.src.slice(n.start, n.end), '']; const f = this['s_' + n.type]; if (f) return f.call(this, n); const k = this.site(n, 'line', n.type); return [this.step(k), this.src.slice(n.start, n.end), '']; }
  step(k) { return `${this.go(k)};`; }
  go(k) { return this.scope.home.sleeps ? `_cj_g(${k},${this.me()})` : `_cj_s(${k})`; }
  /** The lines that belong to an if or a loop, always between { } */
  body(n, first = '', loop = 0) {
    return this.block(s => {
      if (loop) s.loopTop = true;
      const list = n.type === 'BlockStatement' ? n.body : [n];
      this.lexical(list);
      const parts = this.list(list), t = n.type === 'BlockStatement' ? this.cut(n.start + 1, n.end - 1, parts) : this.cut(n.start, n.end, parts);
      return `{${first}${s.mark ? `const _cj_i${s.loop}=_cj_mark();` : ''}${t}}`;
    }, loop);
  }
  span(n, name) { return this.site(n, 'branch', name); }
  branch(n, k, yes, first, loop) { const b = this.under(k, () => this.span(n, yes)); return this.under(b, () => this.body(n, first, loop)); }

  s_EmptyStatement(n) { return ['', this.src.slice(n.start, n.end), '']; }
  s_DebuggerStatement(n) { return this.s_EmptyStatement(n); }
  s_WithStatement(n) { return this.s_EmptyStatement(n); }
  s_BlockStatement(n) { return ['', this.body(n), '']; }
  s_FunctionDeclaration(n) { return ['', this.fn(n, n.id ? n.id.name : 'default'), '']; }
  s_ClassDeclaration(n) { return ['', this.named('default', () => this.cls(n)), '']; }

  s_ExpressionStatement(n) {
    const e = bare(n.expression), end = this.src.slice(n.expression.end, n.end);
    if (e.type === 'Literal' || n.directive) return this.s_EmptyStatement(n);
    const wide = t => this.src.slice(n.start, e.start).replace(/[^(\n]/g, '') + t + this.src.slice(e.end, n.expression.end) + end;       // the brackets around it stay
    if (e.type === 'AssignmentExpression') {
      const k = this.site(n, 'line', e.operator === '=' ? 'assign' : 'augment', e.operator === '=' ? {} : { sign: e.operator }), [t, v] = this.under(k, () => this.assign(e));
      this.more(k, { value: v });
      return [this.step(k), wide(t), ''];
    }
    if (e.type === 'UpdateExpression') { const k = this.site(n, 'line', 'augment', { sign: e.operator }), [t, v] = this.under(k, () => this.x_UpdateExpression(e, true)); this.more(k, { value: v }); return [this.step(k), wide(t), '']; }
    const k = this.site(n, 'line', 'expr'), [t, v] = this.sub(k, n.expression);
    this.more(k, { value: v });
    return [this.step(k), t + end, ''];
  }

  // const fs = require('fs'): the program only loads something. That is no step
  loads(n) { return n.declarations.length > 0 && n.declarations.every(d => { let e = d.init && bare(d.init); while (e && e.type === 'MemberExpression' && !e.computed) e = bare(e.object); return e && e.type === 'CallExpression' && e.callee.type === 'Identifier' && e.callee.name === 'require' && e.arguments.length === 1 && e.arguments[0].type === 'Literal' && this.where('require').free; }); }
  s_VariableDeclaration(n) {
    if (this.loads(n)) {
      const k = this.site(n, 'import'), post = [];
      for (const d of n.declarations) {
        let e = bare(d.init), what = null;
        while (e.type === 'MemberExpression') { what = this.keyName(e.property); e = bare(e.object); }
        for (const x of namesIn(d.id)) if (x.path.every(q => typeof q === 'string') && x.path.length < 2) { const t = this.under(k, () => this.nameSite(x.node, x.node.name, { set: 1, module: e.arguments[0].value, what: x.path[0] || what || '' })); post.push(`_cj_imp(${t},()=>${x.node.name},${/^[./]/.test(e.arguments[0].value) ? 1 : 0});`); }
      }
      return [`_cj_at(${k});`, this.src.slice(n.start, n.end), ';' + post.join('')];
    }
    if (n.kind === 'var' && n.declarations.every(d => !d.init)) return this.s_EmptyStatement(n);
    if (n.declarations.every(d => d.id.type === 'Identifier' && d.init && isUnnamed(d.init))) return ['', this.declarators(n, 0, false)[0], ''];       // const f = () => …: only a function is made, like with "function f"
    const k = this.site(n, 'line', 'assign'), [t, post] = this.under(k, () => this.declarators(n, k, true));
    return [this.step(k), t, post];
  }
  /** let a = 1, { b } = x   Gives [new text, what has to be noted after the line] */
  declarators(n, k, value) {
    const cuts = [], post = [], last = n.declarations.length - 1;
    n.declarations.forEach((d, i) => {
      if (d.id.type === 'Identifier') {
        const name = d.id.name;
        if (!d.init) { if (n.kind !== 'var') { const t = this.nameSite(d.id, name, { set: 1, from: 0, empty: 1 }); cuts.push([d.id.end, d.id.end, `=_cj_w(${t},undefined)`]); } return; }
        const [t, v] = this.named(name, () => this.expr(d.init));
        if (value && !i) this.more(k, { value: v });
        if (isUnnamed(d.init)) { cuts.push([d.init.start, d.init.end, t]); return; }
        const [a, b] = this.target(d.id, v);
        cuts.push([d.init.start, d.init.end, a + t + b]);
        return;
      }
      const [t, v] = this.expr(d.init), after = [], p = this.pattern(d.id, v, after);
      if (value && !i) this.more(k, { value: v });
      cuts.push([d.id.start, d.id.end, p], [d.init.start, d.init.end, this.checked(d.id, d.init, t)]);
      if (i < last || !value) cuts.push([d.end, d.end, `,_cj_d${v || this.o.next()}=(${after.join(',') || 0})`]); else post.push(...after);       // the next one may use these names already
    });
    return [this.cut(n.start, n.end, cuts), post.length ? `;${post.join(';')};` : ''];
  }

  s_ReturnStatement(n) {
    const k = this.site(n, 'line', 'return'), [t, p] = n.argument ? this.sub(k, n.argument) : ['undefined', 0], s = this.scope.home;
    this.more(k, { value: p });
    if (s.kind !== 'function') return [this.step(k), n.argument ? this.cut(n.start, n.end, [[n.argument.start, n.argument.end, t]]) : this.src.slice(n.start, n.end), ''];
    const end = n.argument ? this.src.slice(n.argument.end, n.end) : this.src.slice(n.start + 6, n.end);
    return [this.step(k), `return ${s.bare ? `_cj_bo(${p},_cj_me${s.site},` : `_cj_b(${p},`}${n.argument ? this.src.slice(n.start + 6, n.argument.start) : ''}${t})${end}`, ''];
  }
  s_ThrowStatement(n) { const k = this.site(n, 'line', 'raise'), [t, v] = this.sub(k, n.argument); this.more(k, { value: v }); return [this.step(k), this.cut(n.start, n.end, [[n.argument.start, n.argument.end, t]]), '']; }
  s_BreakStatement(n) {
    const k = this.site(n, 'line', 'break'), to = n.label ? this.loops.findLast(l => l.label === n.label.name) : this.loops[this.loops.length - 1];
    return [this.step(k) + (to && to.site ? `_cj_br(${to.site});` : ''), this.src.slice(n.start, n.end), ''];
  }
  s_ContinueStatement(n) { const k = this.site(n, 'line', 'continue'); return [this.step(k), this.src.slice(n.start, n.end), '']; }

  test(n, k) { const [t, p] = this.sub(k, n); this.more(k, { test: p }); return t; }
  s_IfStatement(n) {
    const k = this.site(n, 'if'), t = this.test(n.test, k), cuts = [[n.test.start, n.test.end, `_cj_t(${k},${t})`], [n.consequent.start, n.consequent.end, this.branch(n.consequent, k, 'yes')]];
    if (n.alternate) cuts.push([n.alternate.start, n.alternate.end, this.branch(n.alternate, k, 'else')]);
    return [this.step(k), this.cut(n.start, n.end, cuts), ''];
  }
  inLoop(k, f) { this.loops.push({ site: k, label: this.label }); this.label = null; try { return f(); } finally { this.loops.pop(); } }

  s_WhileStatement(n) {
    const k = this.site(n, 'while', 'while'), t = this.test(n.test, k), b = this.inLoop(k, () => this.branch(n.body, k, 'yes', '', k));
    return ['', this.cut(n.start, n.end, [[n.test.start, n.test.end, `_cj_t(${k},(${this.go(k)},${t}))`], [n.body.start, n.body.end, b]]), ''];
  }
  s_DoWhileStatement(n) {
    const k = this.site(n, 'while', 'do'), t = this.test(n.test, k), b = this.inLoop(k, () => this.branch(n.body, k, 'yes', '', k));
    return [`${this.step(k)}_cj_t(${k},true);`, this.cut(n.start, n.end, [[n.test.start, n.test.end, `_cj_t(${k},(${this.go(k)},${t}))`], [n.body.start, n.body.end, b]]), ''];
  }
  // for (let i = 0; i < n; i++): the beginning belongs to the first round. In every later round the last part comes first, then the question
  s_ForStatement(n) {
    const k = this.site(n, 'while', 'for');
    return this.block(() => {
      const cuts = [];
      if (n.init && n.init.type === 'VariableDeclaration') { this.lexical([n.init]); cuts.push([n.init.start, n.init.end, this.under(k, () => this.declarators(n.init, k))[0]]); } else if (n.init) cuts.push([n.init.start, n.init.end, this.loose(n.init, k)]);
      const semi1 = this.semicolon(n.init ? n.init.end : this.src.indexOf('(', n.start) + 1), semi2 = this.semicolon(n.test ? n.test.end : semi1 + 1);
      if (n.test) cuts.push([n.test.start, n.test.end, `_cj_t(${k},${this.test(n.test, k)})`]); else { this.more(k, { test: this.under(k, () => this.site({ start: semi1, end: semi2 + 1 }, 'const', '', { value: 'T' })) }); cuts.push([semi1 + 1, semi1 + 1, `_cj_t(${k},true)`]); }
      if (n.update) cuts.push([n.update.start, n.update.end, `(${this.go(k)},${this.loose(n.update, k)})`]); else cuts.push([semi2 + 1, semi2 + 1, this.go(k)]);
      cuts.push([n.body.start, n.body.end, this.inLoop(k, () => this.branch(n.body, k, 'yes', '', k))]);
      return [this.step(k), this.cut(n.start, n.end, cuts), ''];
    }, k);
  }
  semicolon(at) { while (this.src[at = this.skip(at)] !== ';') at++; return at; }
  loose(n, k) {                                                // i++, j--   the result is not used
    const e = bare(n);
    if (e.type === 'SequenceExpression') return this.cut(n.start, n.end, e.expressions.map(q => [q.start, q.end, this.loose(q, k)]));
    return this.under(k, () => (e.type === 'UpdateExpression' ? this.x_UpdateExpression(e, true)[0] : e.type === 'AssignmentExpression' ? `(${this.assign(e)[0]})` : this.expr(n)[0]));
  }
  s_ForOfStatement(n) {
    const k = this.site(n, 'for', n.type === 'ForInStatement' ? 'in' : 'of'), [t, v] = this.sub(k, n.right), sleeps = this.scope.home.sleeps;
    this.more(k, { value: v });
    return this.block(() => {
      const cuts = [[n.right.start, n.right.end, n.type === 'ForInStatement' ? t : n.await ? `_cj_ai(${this.about(n.right, 1)},${this.me()},${t})` : `_cj_may(${this.about(n.right, 1)},${t})`]], after = [], left = n.left.type === 'VariableDeclaration' ? n.left.declarations[0].id : bare(n.left);
      if (n.left.type === 'VariableDeclaration') this.lexical([n.left]);
      this.under(k, () => {
        for (const x of namesIn(left)) if (x.node.type === 'Identifier') { const way = x.rest ? { rest: v } : x.path.length === 1 && typeof x.path[0] === 'number' ? { nth: x.path[0] } : x.path.length ? { path: x.path } : {}, [a, b] = this.target(x.node, v, 0, { each: 1, ...way, ...(n.type === 'ForInStatement' ? { keys: 1 } : {}) }); after.push(`${a}${x.node.name}${b};`); }
        if (/Pattern$/.test(left.type)) cuts.push([left.start, left.end, this.normals(left, [])]);
      });
      cuts.push([n.body.start, n.body.end, this.inLoop(k, () => this.branch(n.body, k, 'yes', `${sleeps ? `_cj_g(0,${this.me()});` : ''}_cj_f(${k});${after.join('')}`, k))]);
      return [this.step(k), this.cut(n.start, n.end, cuts), `${sleeps ? `_cj_g(0,${this.me()});` : ''}_cj_l(${k});`];
    }, k);
  }
  s_ForInStatement(n) { return this.s_ForOfStatement(n); }
  s_LabeledStatement(n) {
    if (LOOPS.has(n.body.type)) this.label = n.label.name; else this.loops.push({ site: 0, label: n.label.name });
    const [a, t, b] = this.stmt(n.body);
    if (!LOOPS.has(n.body.type)) this.loops.pop();
    return [a, this.src.slice(n.start, n.body.start) + t, b];
  }
  s_SwitchStatement(n) {
    const k = this.site(n, 'match'), [t, v] = this.sub(k, n.discriminant);
    this.more(k, { value: v });
    this.loops.push({ site: 0, label: null });
    const cuts = this.block(() => {
      for (const c of n.cases) this.lexical(c.consequent);
      return n.cases.flatMap(c => {
        const q = this.under(k, () => this.span(c, 'case')), out = c.test ? [[c.test.start, c.test.end, this.sub(q, c.test)[0]]] : [];
        this.under(q, () => { const list = this.list(c.consequent); if (list.length) list[0][2] = `_cj_case(${q});` + list[0][2]; out.push(...list); });
        return out;
      });
    });
    this.loops.pop();
    return [this.step(k), this.cut(n.start, n.end, [[n.discriminant.start, n.discriminant.end, t], ...cuts]), ''];
  }
  s_TryStatement(n) {
    const k = this.site(n, 'try'), cuts = [[n.block.start, n.block.end, this.under(k, () => this.body(n.block))]], h = n.handler;
    if (h) {
      const p = h.param, q = this.under(k, () => this.site(h, 'except', p && p.type === 'Identifier' ? p.name : ''));
      this.under(q, () => this.block(() => {
        for (const x of p ? namesIn(p) : []) this.declare(x.node);
        const name = p && p.type === 'Identifier' ? p.name : '_cj_e', t = p && p.type === 'Identifier' ? this.nameSite(p, p.name, { set: 1 }) : 0, after = [], pat = p && p.type !== 'Identifier' ? this.pattern(p, 0, after) : '';
        const first = `_cj_h(${q},${t},${name},${this.hasMe() ? this.me() : 0});${pat ? `let ${pat}=_cj_e;${after.join(';')};` : ''}`;
        cuts.push([h.start, h.body.start, `catch${this.lines(h.start, h.body.start)}(${name})`], [h.body.start, h.body.end, this.body(h.body, first)]);
      }));
    }
    if (n.finalizer) cuts.push([n.finalizer.start, n.finalizer.end, this.under(k, () => this.body(n.finalizer))]);
    return ['', this.cut(n.start, n.end, cuts), ''];
  }

  // ---- import and export
  s_ImportDeclaration(n) {
    const k = this.site(n, 'import'), post = n.specifiers.map(s => { const what = s.type === 'ImportSpecifier' ? String(s.imported.name === undefined ? s.imported.value : s.imported.name) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*', t = this.under(k, () => this.nameSite(s.local, s.local.name, { set: 1, module: n.source.value, what })); return `_cj_imp(${t},()=>${s.local.name},${/^[./]/.test(n.source.value) ? 1 : 0});`; });
    return ['', this.src.slice(n.start, n.end), ';' + post.join('')];
  }
  s_ExportAllDeclaration(n) { return this.s_EmptyStatement(n); }
  s_ExportNamedDeclaration(n) {
    if (!n.declaration) return this.s_EmptyStatement(n);
    const [a, t, b] = this.stmt(n.declaration);
    return [a, this.cut(n.start, n.end, [[n.declaration.start, n.declaration.end, t]]), b];
  }
  s_ExportDefaultDeclaration(n) {
    const d = n.declaration;
    if (/Declaration$/.test(d.type) || isFunction(d)) return ['', this.cut(n.start, n.end, [[d.start, d.end, /Declaration$/.test(d.type) ? this.stmt(d)[1] : this.named('default', () => this.expr(d))[0]]]), ''];
    const k = this.site(n, 'line', 'expr'), [t, v] = this.sub(k, d);
    this.more(k, { value: v });
    return [this.step(k), this.cut(n.start, n.end, [[d.start, d.end, t]]), ''];
  }

  // ---------------------------------------------------------------- a whole file

  whole() {
    const t = this.tree, k = this.site({ start: 0, end: this.src.length }, 'module', this.name), s = this.scope = new Scope('module', k, null);
    this.o.info[k].file = this.file;
    s.names.set('this', 'this');
    this.hoist(t, s); this.lexical(t.body, s);
    s.sleeps = this.isModule && this.sleeps(t);
    const from = t.body.findIndex(q => !q.directive), first = from < 0 ? t.body.length : from, parts = this.under(k, () => this.list(t.body.slice(first)));
    let out = this.cut(0, this.src.length, parts);
    if (this.isModule) { const at = first ? t.body[first - 1].end : this.src.startsWith('#!') ? this.src.indexOf('\n') + 1 : 0; out = `${this.src.slice(0, at)}${first ? ';' : ''}const _cj_me${k}=_cj_in(${k},[],0);${out.slice(at)}\n;_cj_out(_cj_me${k});`; }
    return { text: out, site: k, sites: this.sites };
  }
}

module.exports = { Change, bare, namesIn };
