'use strict';
// Runs one JavaScript program with Node.js and writes a diary of everything that it does. Used by engine/tape/run.js, never by people.
//   node --expose-internals record.js <folder for the diary> <folder of the project> <program.js> [arguments]
// How: change.js puts a small call around every value and every line of the project. These calls are here. Each one notes something and gives
// the same value back. So the program does the same as always, only slower. Packages (node_modules) are not changed.
// --expose-internals: Node.js has a reader for JavaScript inside (acorn). With this word we may use it, and nothing must be installed.
// The words of the diary are explained in engine/tape/read.js.
const fs = require('fs');
const path = require('path');
const util = require('util');
const Module = require('module');
const { fileURLToPath } = require('url');
const { Change } = require('./change');
const { moreThanTypes } = require('./types');

const { isProxy, isPromise, isDate, isRegExp, isMap, isSet, isTypedArray, isArgumentsObject, isModuleNamespaceObject, isBoxedPrimitive, isNativeError, isGeneratorObject } = util.types;
const { writeSync, openSync, closeSync, renameSync, existsSync, writeFileSync, readFileSync } = fs;                    // the program may change fs later
const { getPrototypeOf, getOwnPropertyDescriptor: own, defineProperty, keys: keysOf } = Object, { stringify } = JSON, { isArray } = Array, now = Date.now, apply = Reflect.apply;
const NativeTypeError = TypeError, NativeError = Error, codeOf = Function.prototype.toString;
const MOST = Number(process.env.CJ_EVENTS) || 2400000;          // how many events we keep
const FIRST = !!process.env.CJ_FIRST;                          // keep the beginning of a long run, and not its end
const WINDOW = 64, DEPTH = 200, BIG = 1000;                    // how many values of a list; how many new things at once; an object with so many names is not looked through again

// ---------------------------------------------------------------- the diary

const folder = process.argv[2], root = path.resolve(process.argv[3] || '.'), target = process.argv[4];
const TAPE = path.join(folder, 'run.tape'), STOP = path.join(folder, 'stop');
let tape = openSync(TAPE, 'w'), sitesFile = openSync(path.join(folder, 'run.sites'), 'w');
let on = true, buf = '', count = 0, part = 0, full = false, direct = false, last = now(), looked = last;
const half = FIRST ? MOST : Math.max(1000, MOST >> 1);

function add(line) {
  buf += line;
  if ((++count & 1023) === 0 || direct) slow();
}
function flush() {
  if (!buf) return;
  const t = buf;
  buf = '';
  if (on) writeSync(tape, t);
}
function slow() {
  const t = now();
  if (buf.length > 65536 || t - last > 100 || direct) { flush(); last = t; }
  if (t - looked > 100) { looked = t; if (existsSync(STOP)) stopped(); }
  if (count >= half && on) { if (FIRST) { flush(); on = false; writeFileSync(path.join(folder, 'run.short'), '1'); } else full = true; }
}
function stopped() {                                           // the tool stops the program, because it takes too long
  if (on) { buf += '!\n'; flush(); on = false; try { writeFileSync(path.join(folder, 'run.alive'), stringify(process.getActiveResourcesInfo())); } catch { /* an older Node.js */ } }
  process.reallyExit(134);
}

// ---------------------------------------------------------------- calls

// seen: the lists and objects that this line read. A library function could change them
class Call { constructor(id, up, site, outer, mark) { this.id = id; this.up = up; this.back = up; this.site = site; this.outer = outer; this.mark = mark; this.things = []; this.seen = []; this.bad = false; this.broke = 0; this.lets = null; this.values = null; this.part = part; this.passes = false; this.at = 0; } }
const top = new Call(0, null, 0, null, 0);                     // nothing of ours is running
top.back = top;
let cur = top, calls = 0, marks = 0, epoch = 0, number = 0;    // epoch goes up when a library function could have changed something
const info = [];                                               // number of a place -> what we need to know about it while the program runs
const modules = new Map();                                     // own file -> its call
const files = new Map(), texts = [], origins = [];             // own file -> number;  number -> { source, text };  function -> where its text was

// ---------------------------------------------------------------- values

const known = new WeakMap();                                   // object -> what we wrote about it last
const functions = new WeakMap(), kinds = new WeakMap(), classes = new WeakMap(), classAt = new Map(), libraries = new WeakMap();
const small = Array.from({ length: 1100 }, (_, i) => String(i));
class Thing { constructor(n, box, type) { this.n = n; this.box = box; this.type = type; this.fields = new Map(); this.size = -1; this.epoch = -1; this.part = part; this.hidden = null; } }

/** A value that is no object, as one word */
function raw(x) {
  switch (typeof x) {
    case 'number': return Number.isInteger(x) && !(x === 0 && 1 / x < 0) ? 'i' + x : Object.is(x, -0) ? 'f-0' : 'f' + x;
    case 'string': return x.length <= 300 ? 's' + stringify(x) : 'S' + x.length + ' ' + stringify(x.slice(0, 300));
    case 'boolean': return x ? 'T' : 'F';
    case 'undefined': return 'U';
    case 'bigint': return 'r"' + x + 'n"';
    case 'symbol': return 'r' + stringify(String(x));
    default: return 'n';
  }
}
function val(x) {
  if (typeof x === 'function') return functionText(x);
  if (typeof x !== 'object' || x === null) return raw(x);
  const e = known.get(x);
  if (e !== undefined) { if (e.box === 'text') return e.type(x); if (e.part !== part) again(x, e); return 'o' + e.n; }
  return first(x);
}
function functionText(f) {
  const c = classes.get(f);
  if (c !== undefined) { const e = known.get(f); if (e === undefined) return 'o' + register(f, 'class', c.name).n; if (e.part !== part) again(f, e); return 'o' + e.n; }
  let t = functions.get(f);
  if (t === undefined) functions.set(f, t = 'k' + stringify(/^class\b/.test(isProxy(f) ? '' : codeOf.call(f).slice(0, 6)) ? 'class ' + nameOf(f) : nameOf(f) ? 'function ' + nameOf(f) : 'a function'));
  return t;
}
function nameOf(f) { if (isProxy(f)) return 'Proxy'; const d = own(f, 'name'); return d && typeof d.value === 'string' ? d.value : ''; }
/** The class of an object: { name, own }. Only looks, and runs nothing of the program */
function kindOf(x) {
  const p = getPrototypeOf(x);
  if (p === null) return PLAIN;
  let k = kinds.get(p);
  if (k !== undefined) return k;
  let maker;
  for (let q = p, i = 0; q && i < 50 && !isProxy(q); q = getPrototypeOf(q), i++) { const d = own(q, 'constructor'); if (d) { maker = d.value; break; } }
  const tag = p !== Object.prototype && (typeof maker !== 'function' || maker === Object) && own(p, Symbol.toStringTag);      // an iterator, a generator
  if (tag && typeof tag.value === 'string') k = { name: tag.value, own: false }; else if (typeof maker !== 'function' || maker === Object) k = PLAIN; else { const c = classes.get(maker), name = c ? c.name : nameOf(maker); k = { name: name || 'Object', own: !!c || isOwn(maker) || (name === 'Object' && maker !== Object) }; }
  kinds.set(p, k);
  return k;
}
const PLAIN = { name: 'Object', own: true };
const asText = f => new Thing(0, 'text', f);
const cutText = t => (t.length > 200 ? t.slice(0, 200) + '…' : t);

function first(x) {
  let e = null;
  if (isProxy(x)) return 'o' + register(x, 'other', 'Proxy').n;
  const k = kindOf(x);
  if (isArray(x)) return 'o' + register(x, 'list', k.name).n;
  if (x === globalThis) return 'o' + register(x, 'other', 'global').n;
  if (libraries.has(x)) e = asText(() => 'k' + stringify('module ' + libraries.get(x)));
  else if (isDate(x)) e = asText(y => 'r' + stringify(Number.isNaN(Date.prototype.getTime.call(y)) ? 'Invalid Date' : 'Date ' + Date.prototype.toISOString.call(y)));
  else if (isRegExp(x)) { const t = 'r' + stringify(cutText(RegExp.prototype.toString.call(x))); e = asText(() => t); } else if (Buffer.isBuffer(x)) e = asText(y => 'r' + stringify(`<Buffer ${y.subarray(0, 20).toString('hex').replace(/..(?=.)/g, '$& ')}${y.length > 20 ? ` … ${y.length} bytes` : ''}>`));
  else if (isBoxedPrimitive(x)) { const t = 'r' + stringify(cutText(util.inspect(x))); e = asText(() => t); } else if (isModuleNamespaceObject(x)) e = asText(() => 'k"module"');
  if (e) { known.set(x, e); return e.type(x); }
  const box = isMap(x) ? 'dict' : isSet(x) ? 'set' : isTypedArray(x) || isArgumentsObject(x) ? 'list' : isNativeError(x) || x instanceof NativeError ? 'error' : k.own && !isPromise(x) && !isGeneratorObject(x) ? 'object' : 'other';
  return 'o' + register(x, box, isArgumentsObject(x) ? 'Arguments' : k.name).n;
}

let busy = false;
const pending = [];
/** A list, an object: it gets a number, and we write down what is in it */
function register(x, box, type) {
  const e = new Thing(++number, box, type);
  known.set(x, e);
  tell(x, e);
  return e;
}
function tell(x, e) {
  add(`n${e.n}\t${e.box}\t${e.type}\n`);
  if (e.box === 'other') return;
  pending.push(x, e);
  if (busy) return;
  busy = true;
  try { for (let k = 0; pending.length; k++) { const y = pending.shift(), f = pending.shift(); if (k > DEPTH) f.epoch = -1; else scan(y, f); } } finally { busy = false; pending.length = 0; }       // too many new things at once: we look again when somebody reads it
}
function again(x, e) { e.part = part; e.fields = new Map(); e.size = -1; e.epoch = -1; tell(x, e); }      // a long run: the new part does not know it yet

/** Compares the content with what we know, and writes down the differences. U: nobody of us saw how it changed */
function scan(x, e, mark = 'U\n') {
  const old = e.fields, who = e.n, fresh = e.size < 0;
  if (fresh) mark = '';
  e.epoch = epoch;
  let size = 0, here = null;
  const put = (key, w) => { if (old.get(key) === w) return; if (mark) { add(mark); mark = ''; } add(`o${who}\t${key}\t${w}\n`); old.set(key, w); };
  const gone = () => { if (old.size > here.size) for (const k of old.keys()) if (!here.has(k)) { if (mark) { add(mark); mark = ''; } add(`d${who}\t${k}\n`); old.delete(k); } };
  switch (e.box) {
    case 'list': {
      size = x.length;
      const n = size <= WINDOW ? size : WINDOW - 4;
      for (let i = 0; i < n; i++) put(small[i], val(x[i]));
      if (size > WINDOW) for (let i = size - 4; i < size; i++) put(String(i), val(x[i]));
      break;
    }
    case 'dict': { size = mapSize.call(x); here = new Set(); for (const [k, v] of mapEntries.call(x)) { const q = val(k); here.add(q); put(q, val(v)); if (here.size >= WINDOW) break; } if (size <= WINDOW) gone(); break; }
    case 'set': { size = setSize.call(x); here = new Set(); for (const v of setValues.call(x)) { const q = val(v); here.add(q); put(q, 'T'); if (here.size >= WINDOW) break; } if (size <= WINDOW) gone(); break; }
    default: {
      if (!fresh && e.size > BIG) return;
      const names = keysOf(x);
      here = new Set();
      if (e.box === 'error') { const d = own(x, 'message'); here.add('message'); put('message', raw(d && typeof d.value === 'string' ? d.value : '')); }
      if (e.hidden) for (const [k, v] of e.hidden) { here.add(k); put(k, val(v)); }
      for (const k of names) {
        const d = own(x, k);
        if (!d || !('value' in d) || (e.box === 'class' && typeof d.value === 'function')) continue;      // a getter is a function of the program: we do not run it
        const q = clean(k);
        here.add(q); put(q, val(d.value));
        if (here.size >= WINDOW) break;
      }
      size = names.length + (e.hidden ? e.hidden.size : 0);
      if (size <= WINDOW) gone();
    }
  }
  if (size !== e.size) { if (mark) add(mark); add(`z${who}\t${size}\n`); e.size = size; }
}
const clean = k => (/[\t\n\r]/.test(k) ? k.replace(/[\t\n\r]/g, ' ') : k);
const mapSize = own(Map.prototype, 'size').get, setSize = own(Set.prototype, 'size').get, mapEntries = Map.prototype.entries, setValues = Set.prototype.values;
const sizeOf = (x, e) => (e.box === 'list' ? x.length : e.box === 'dict' ? mapSize.call(x) : e.box === 'set' ? setSize.call(x) : e.size);
const isObject = x => (typeof x === 'object' && x !== null) || (typeof x === 'function' && classes.has(x));

/** Did somebody change this thing since we saw it last? */
function look(x, mark) {
  const e = known.get(x);
  if (e === undefined) { val(x); return; }
  if (e.box === 'text' || e.box === 'other') return;
  if (e.part !== part) { again(x, e); return; }
  if (e.epoch !== epoch || sizeOf(x, e) !== e.size) scan(x, e, mark);
}
/** The word of a value, and if it is an object we look into it too */
function see(x) {
  if (isObject(x)) { if (cur.seen.length > 40) cur.seen = cur.seen.slice(-12); cur.seen.push(x); look(x); }
  return val(x);
}
/** The value of a property, without running anything of the program. UNSURE: only the program itself could say it */
const UNSURE = Symbol('unsure');
function peek(x, name) {
  let p = x;
  if (typeof x === 'string') { if (name === 'length' || own(x, name)) return x[name]; p = String.prototype; } else if (typeof x === 'number') p = Number.prototype; else if (typeof x === 'boolean') p = Boolean.prototype; else if (typeof x === 'bigint') p = BigInt.prototype; else if (typeof x === 'symbol') p = Symbol.prototype;
  for (let i = 0; p && i < 100; p = getPrototypeOf(p), i++) { if (isProxy(p)) return UNSURE; const d = own(p, name); if (d) return 'value' in d ? d.value : UNSURE; }
  return undefined;
}

// ---------------------------------------------------------------- what the changed program calls

function h_at(k) { cur.at = quiet = k; }                       // const shop = require('./shop'): no step, but it can fail
let quiet = 0;
function h_s(k) {                                              // a line begins
  if (full) restart();
  if (cur.things.length) cur.things.length = 0;
  if (cur.seen.length) cur.seen.length = 0;
  cur.at = k;
  add(`s${k}\n`);
}
function h_g(k, me) { if (cur !== me) backTo(me); if (k) h_s(k); }        // a line in a function that can sleep (yield, await)
function backTo(me) {
  me.back = cur;
  if (me.part !== part) reopen(me);
  cur = me;
  add(`r${me.id}\t${me.back.id}\n`);
}
function h_v(k, x) { add(`v${k}\t${isObject(x) ? see(x) : val(x)}\n`); return x; }      // the value of a name
function h_e(k, x) { add(`v${k}\t${val(x)}\n`); return x; }    // the result of a calculation
function h_n(k, x) { if (cur.seen.length > 40) cur.seen = cur.seen.slice(-12); cur.seen.push(x); add(`v${k}\t${val(x)}\n`); return x; }      // a new list, a new object
function h_un(k) { add(`v${k}\tU\n`); return undefined; }      // a?.b, and a is nothing
function h_o(x) { cur.things.push(x); return x; }              // the thing before a point or a bracket
function h_x(key) { cur.things.push(key); return key; }        // the thing between the brackets
const h_it = () => cur.things.pop(), h_it2 = () => cur.things.splice(-2, 1)[0];
function h_keep(x) { cur.things.push(x); return x; }
function h_nil(x) { if (x === null || x === undefined) return true; cur.things.push(x); return false; }
function h_nil2(x) { if (x === null || x === undefined) { cur.things.pop(); return true; } cur.things.push(x); return false; }
function h_fst(x) { return x; }

const ref = x => { if (!isObject(x)) return 'o0'; const w = val(x); return w[0] === 'o' ? w : 'o0'; };
const keyOf = key => (typeof key === 'symbol' ? String(key) : clean(String(key)));

/** obj.name or obj[key] was read. Does the diary know this value already? */
function wasRead(obj, q, w) {
  if (!isObject(obj)) return;
  const e = known.get(obj);
  if (e === undefined || e.box === 'other' || e.box === 'text' || e.box === 'dict' || e.box === 'set') return;
  const old = e.fields.get(q);
  if (old === w || (old === undefined && (w[0] === 'k' || ((e.box === 'list' && !/^\d+$/.test(q)) || !own(obj, q) || !('value' in own(obj, q)))))) return;
  if (old !== undefined && e.size <= BIG) { scan(obj, e); if (e.fields.get(q) === w) return; }
  add(`${old === undefined ? '' : 'U\n'}o${e.n}\t${q}\t${w}\n`);       // a place that was not in the part that we look at
  if (e.fields.size < 4096) e.fields.set(q, w);
}
function h_a(k, name, x) {                                     // obj.name was read
  const obj = cur.things.pop(), r = ref(obj), w = isObject(x) ? see(x) : val(x);
  if (name[0] !== '#') wasRead(obj, name, w);
  add(`a${k}\t${r}\t${name}\t${w}\n`);
  return x;
}
function h_i(k, x) {                                           // obj[key] was read
  const key = cur.things.pop(), obj = cur.things.pop(), r = ref(obj), w = isObject(x) ? see(x) : val(x), q = keyOf(key);
  wasRead(obj, q, w);
  add(`a${k}\t${r}\t${q}\t${w}\n`);
  return x;
}
// x += 1, obj.a += 1: what was there before
function h_oo(k, name, obj) { cur.things.push(obj); if (name[0] !== '#') before(k, obj, name); else if (isObject(obj)) { const e = known.get(obj); if (e && e.hidden && e.hidden.has(name)) add(`a${k}\t${ref(obj)}\t${name}\t${val(e.hidden.get(name))}\n`); } return obj; }
function h_xo(k, key) { const obj = cur.things[cur.things.length - 1]; cur.things.push(key); before(k, obj, key); return key; }
function before(k, obj, key) {
  if (obj === null || obj === undefined) return;
  const x = peek(obj, key);
  if (x === UNSURE) return;
  const r = ref(obj), w = val(x), q = keyOf(key);
  wasRead(obj, q, w);
  add(`a${k}\t${r}\t${q}\t${w}\n`);
}

/** Remembers the variables of the calls that are open: a long run needs them, when its beginning is thrown away */
function remember(s, x) {
  let c = cur;
  if (s.scope === 'g') c = modules.get(s.file); else if (s.scope === 'f') while (c && c.site !== s.owner) c = c.outer;
  if (c) (c.lets || (c.lets = new Map())).set(s.name, x);
}
function h_w(k, x) {                                           // a name got a value
  const w = isObject(x) ? see(x) : val(x);
  remember(info[k], x);
  add(`w${k}\t${w}\n`);
  return x;
}
function h_w2(k, old, x) { h_w(k, x); return old; }
function h_su(k, x) { h_w(k, x); return x; }                   // super(…) is done: now there is a "this"

function h_q(k, x) { assigned(k, cur.things.pop(), info[k].member, x); return x; }         // obj.name = … was done
function h_qk(k, x) { const key = cur.things.pop(); assigned(k, cur.things.pop(), key, x); return x; }       // obj[key] = … was done
function assigned(k, obj, name, x) {
  if (!isObject(obj)) return;
  val(obj);
  const e = known.get(obj);
  if (e === undefined || e.box === 'text') return;
  add(`W${k}\to${e.n}\n`);                                     // the next changes come from this place in the line
  if (e.box === 'other') return;
  if (typeof name === 'string' && name[0] === '#' && info[k].member) { hide(obj, e, name, info[k].step ? (typeof x === 'bigint' ? x + BigInt(info[k].step) : x + info[k].step) : x); return; }
  if (typeof name === 'symbol') return;
  const q = String(name);
  if (e.box === 'list') {
    if (/^\d+$/.test(q) && obj.length === e.size) { one(e, q, val(obj[q])); return; }
    scan(obj, e, '');
    if (/^\d+$/.test(q) && +q < obj.length) one(e, q, val(obj[q]));
    return;
  }
  if (e.box === 'dict' || e.box === 'set') return;
  const d = own(obj, q);
  if (d && 'value' in d) { const c = clean(q), is = e.fields.has(c); one(e, c, val(d.value)); if (!is) add(`z${e.n}\t${++e.size}\n`); return; }
  if (!d && e.fields.has(clean(q))) { add(`d${e.n}\t${clean(q)}\n`); e.fields.delete(clean(q)); if (e.size > 0) add(`z${e.n}\t${--e.size}\n`); return; }
  scan(obj, e, '');
}
function one(e, q, w) { if (e.fields.has(q) || e.fields.size < 4096) e.fields.set(q, w); add(`o${e.n}\t${q}\t${w}\n`); }
function hide(obj, e, name, x) { if (!e.hidden) e.hidden = new Map(); const is = e.hidden.has(name); e.hidden.set(name, x); one(e, name, val(x)); if (!is && e.size >= 0) add(`z${e.n}\t${++e.size}\n`); }
function h_fi(k, me, name, x) {                                // class Shop { count = 0; #secret = 1 }
  val(me);
  const e = known.get(me);
  if (e === undefined || e.box === 'text' || e.box === 'other' || name === null || typeof x === 'function') return x;
  add(`W${k}\to${e.n}\n`);
  if (name[0] === '#') { hide(me, e, name, x); return x; }
  const is = e.fields.has(name);
  one(e, clean(name), val(x));
  if (!is) add(`z${e.n}\t${++e.size}\n`);
  return x;
}

// ---- calls
const ownCache = new WeakMap();
function isOwn(f) {
  let c = classes.get(f);
  if (c !== undefined) { for (let i = 0; c && i < 50; i++) { if (c.ctor) return true; f = getPrototypeOf(f); c = classes.get(f); if (!c) return typeof f === 'function' && f !== Function.prototype && isOwn(f); } return false; }
  let o = ownCache.get(f);
  if (o === undefined) { o = !isProxy(f) && codeOf.call(f).includes('_cj_in('); ownCache.set(f, o); }
  return o;
}
const pure = new WeakSet(), changing = new WeakSet(), quick = new WeakSet();       // they change none of the things that they get; they change something outside, like a file; they never take long
const stopWith = (k, what) => { const f = () => { const e = new NativeTypeError(`${(info[k] && info[k].said) || '(intermediate value)'} is not a ${what}`); NativeError.captureStackTrace(e, f); throw e; }; return f; };

function called(k, f, obj, method) {
  const mine = typeof f === 'function' && isOwn(f), quiet = !mine && typeof f === 'function' && pure.has(f);
  if (method && isObject(obj)) cur.seen.push(obj);
  if (typeof f === 'function') { if (changing.has(f)) touch(); if (!mine && !quick.has(f)) flush(); } else if (!method && info[k] && info[k].of) add(`v${info[k].of}\t${val(f)}\n`);        // a library function can take very long. What we know until here must be in the file then
  cur.things.push([mine, quiet, f]);
  add(`c${k}\t${mine ? 1 : 0}\t${method ? val(obj) : '-'}\n`);
}
function h_c(k, f) { called(k, f, null, false); return typeof f === 'function' ? f : stopWith(k, 'function'); }        // a function will be called
function h_m(k, name, obj) {                                   // obj.name(…) will be called
  if (obj === null || obj === undefined) return obj;           // Node.js says it best: Cannot read properties of undefined
  const f = peek(obj, name);
  called(k, f === UNSURE ? undefined : f, obj, true);
  return f === UNSURE || typeof f === 'function' ? obj : { __proto__: null, [name]: stopWith(k, 'function') };
}
function h_mp(k, obj) { if (obj === null || obj === undefined) return obj; cur.things.push([true, false, null]); add(`c${k}\t1\t${val(obj)}\n`); return obj; }
let theKey;
function h_mk(k, obj, key) {                                   // obj[key](…)
  theKey = key;
  if (obj === null || obj === undefined) return obj;
  if (typeof key === 'object' && key !== null) { called(k, undefined, obj, true); return obj; }
  const f = peek(obj, key);
  called(k, f === UNSURE ? undefined : f, obj, true);
  return f === UNSURE || typeof f === 'function' ? obj : { __proto__: null, [key]: stopWith(k, 'function') };
}
const h_key = () => theKey;
function h_nw(k, f) {                                          // new f(…)
  called(k, f, null, false);
  if (typeof f === 'function') try { Reflect.construct(Object, [], f); return f; } catch { /* a small function can not be used with new */ }
  const g = function () { const e = new NativeTypeError(`${(info[k] && info[k].said) || '(intermediate value)'} is not a constructor`); NativeError.captureStackTrace(e, g); throw e; };
  return g;
}
function h_cs(k, site) { const c = classAt.get(site), f = c && getPrototypeOf(c); called(k, typeof f === 'function' ? f : undefined, null, false); }          // super(…)
function h_r(k, x) {                                           // … and gave this back
  const t = cur.things.pop();
  if (isArray(t) && !t[0]) {
    if (!t[1]) { epoch++; for (const y of cur.seen.length > 12 ? cur.seen.slice(-12) : cur.seen.slice()) look(y, ''); }
  }
  add(`v${k}\t${isObject(x) ? see(x) : val(x)}\n`);
  return x;
}

// ---- checks and loops
function h_t(k, x) { add(`t${k}\t${x ? 1 : 0}\n`); return x; }
function h_f(k) { if (full) restart(); if (cur.things.length) cur.things.length = 0; cur.seen.length = 0; cur.at = k; add(`f${k}\n`); }        // a new round of a loop
function h_br(k) { cur.broke = k; }
function h_l(k) { if (cur.broke === k) { cur.broke = 0; return; } add(`F${k}\n`); }       // the loop has nothing left
function h_case(k) { add(`t${k}\t1\n`); }
function h_mark() { add(`C${++marks}\n`); return marks; }      // functions that are made in this round see the variables of this round

// ---- functions
function h_in(k, values, outer, mark) {                        // a function starts
  if (full) restart();
  const me = new Call(++calls, cur, k, outer || null, mark || 0);
  cur = me; me.at = k; me.values = values;
  let t = `e${me.id}\t${k}\t${outer ? outer.id : 0}${mark ? '\t' + mark : ''}\n`;
  if (info[k].kind === 'module') modules.set(info[k].file, me);
  add(t);
  for (let i = 0; i < values.length; i++) { const x = values[i]; t = `p${i}\t${isObject(x) ? see(x) : val(x)}\n`; add(t); }
  if (cur.seen.length) cur.seen.length = 0;
  return me;
}
function h_b(k, x) { add(`q${k}\t${isObject(x) ? see(x) : val(x)}\n`); return x; }       // return x
function h_bo(k, me, x) { h_b(k, x); h_out(me); return x; }
function h_out(me) {                                           // the function is over
  if (me.seen.length) me.seen = [];
  if (cur !== me) {
    let c = cur;
    while (c !== me && c !== top && c.id) c = c.back === c ? top : c.back;
    if (c === me) while (cur !== me) { add(`l${cur.id}\t0\n`); cur = cur.back; } else backTo(me);
  }
  add(`l${me.id}\t${me.bad ? 0 : 1}\n`);
  cur = me.back;
  if (cur === top && now() - last > 5) { flush(); last = now(); }
}
function h_xx(e, me) { if (cur !== me) backTo(me); thrown(e); me.bad = true; return e; }        // an exception leaves the function
function h_h(k, name, e, me) {                                 // catch (e)
  if (me && cur !== me) { let c = cur; while (c !== me && c !== top) c = c.back === c ? top : c.back; if (c === me) while (cur !== me) { add(`l${cur.id}\t0\n`); cur = cur.back; } else backTo(me); }
  const n = thrown(e);
  cur.things.length = 0;
  add(`h${k}\t${n}\n`);
  caught = n;
  if (name) h_w(name, e);
}
function h_y(k, me, x) {                                       // yield x: the function sleeps
  add(`y${k}\t${isObject(x) ? see(x) : val(x)}\n`);
  let b = me.back;
  while (b.passes) b = b.back;                                 // yield* other(): the value goes straight to the one who asked first
  if (b !== me.back) add(`r${b.id}\n`);
  cur = b;
  return x;
}
function h_yd(k, me, x) { me.passes = true; return x; }
function h_aw(me, x) { cur = me.back; add(`r${cur.id}\n`); return x; }        // await x: the function sleeps, and the others go on
function h_z(k, me, x) {                                       // … and wakes up again
  me.passes = false;
  if (cur !== me) backTo(me);
  add(`v${k}\t${isObject(x) ? see(x) : val(x)}\n`);
  return x;
}

// ---- things that must stop with the same words as always
const nothing = x => x === null || x === undefined;
const isIterable = x => { if (nothing(x)) return false; if (isArray(x) || typeof x === 'string') return true; const f = peek(x, Symbol.iterator); return f === UNSURE || typeof f === 'function'; };
function h_may(k, x) {
  if (isIterable(x)) return x;
  const { said, how } = info[k], call = /\(\.\.\.\)$/.test(said) ? said.slice(0, -5) : null;
  const e = new NativeTypeError(how === 2 ? (nothing(x) ? `${said} is not iterable (cannot read property undefined)` : 'Spread syntax requires ...iterable[Symbol.iterator] to be a function') : (how === 4 || (how === 3 && /[.[]/.test(said))) && x === undefined && !call ? 'undefined is not iterable (cannot read property Symbol(Symbol.iterator))' : call ? `${call} is not a function or its return value is not iterable` : `${said} is not iterable`);
  NativeError.captureStackTrace(e, h_may);
  throw e;
}
function h_ds(k, x) {                                          // const { a } = nothing
  if (!nothing(x)) return x;
  const { said, first: name, plain } = info[k], e = new NativeTypeError(plain ? `Cannot read properties of ${x} (reading '${plain}')` : name !== null ? `Cannot destructure property '${name}' of '${said}' as it is ${x}.` : `Cannot destructure '${said}' as it is ${x}.`);
  NativeError.captureStackTrace(e, h_ds);
  throw e;
}
function h_ai(k, me, x) {                                      // for await (… of x): the function sleeps in every round
  if (nothing(x)) return h_may(k, x);
  const make = x[Symbol.asyncIterator], it = make ? apply(make, x, []) : h_may(k, x)[Symbol.iterator]();
  const sleep = r => { if (cur === me) h_aw(me); return r; }, wait = r => (make ? r : Promise.resolve(r.value).then(value => ({ done: r.done, value })));
  const all = { next: v => sleep(wait(it.next(v))), [Symbol.asyncIterator]() { return all; } };
  if (it.return) all.return = v => sleep(wait(it.return(v)));
  return all;
}
function h_k(k, f) { const s = info[k]; classes.set(f, { site: k, name: s.name, ctor: !!s.ctor }); classAt.set(k, f); }       // a class was made
function h_imp(k, get, near) {                                 // import { price } from './shop.js'
  let x;
  try { x = get(); } catch { return; }                         // it has no value yet: two files need each other
  if (typeof x === 'function' && !classes.has(x)) return;
  if (!near) { if (typeof x === 'object' && x !== null && !known.has(x)) libraries.set(x, info[k].module || info[k].name); return; }
  const w = val(x), e = typeof x === 'object' && x !== null ? known.get(x) : null;
  if (w[0] === 'k' || (e && e.box === 'object' && e.size > 0 && [...e.fields.values()].every(v => v[0] === 'k')) || (e && e.box === 'class')) return;
  h_w(k, x);
}

// ---------------------------------------------------------------- exceptions

const errors = new WeakMap();
let errorCount = 0, lastPlain = null, caught = 0;
/** Writes an exception down when we see it for the first time. Gives its number */
function thrown(e) {
  const isThing = (typeof e === 'object' && e !== null) || typeof e === 'function';
  if (isThing) { const n = errors.get(e); if (n) return n; } else if (lastPlain && lastPlain.value === e && lastPlain.n !== caught) return lastPlain.n;
  const n = ++errorCount;
  if (isThing) errors.set(e, n); else lastPlain = { value: e, n };
  if (isThing) repair(e);
  if (cur !== top && cur.at === quiet && quiet) add(`s${quiet}\n`);
  let type, message = '', mro = [], more = {};
  if (isThing && !isProxy(e) && (isNativeError(e) || e instanceof NativeError)) {
    const c = kindOf(e), name = peek(e, 'name'), m = peek(e, 'message');
    type = c.own && c.name !== 'Object' ? c.name : typeof name === 'string' && name ? name : c.name;
    message = typeof m === 'string' ? m : '';
    for (let p = getPrototypeOf(e), i = 0; p && i < 20; p = getPrototypeOf(p), i++) { const d = own(p, 'constructor'), q = d && typeof d.value === 'function' && nameOf(d.value); if (q && q !== 'Object' && !mro.includes(q)) mro.push(q); }
    const code = own(e, 'code'), file = own(e, 'path');
    if (code && typeof code.value === 'string') more.code = code.value;
    if (file && typeof file.value === 'string') more.path = file.value;
  } else { type = isThing ? kindOf(e).name : 'value'; message = isThing ? '' : typeof e === 'string' ? e : String(e); more.plain = val(e); }
  const at = whereOf(e, isThing), files = isThing && filesOf(e, more, at);
  if (files) Object.assign(more, files.more);
  if (files && files.at && at[0] < 0) at.splice(0, 2, ...files.at);
  add(`x${n}\t${type}\t${stringify(message.length > 500 ? message.slice(0, 500) + '…' : message)}\t${at[0]}\t${at[1]}\t${stringify([mro, more])}\n`);
  return n;
}
/** The stack of an error. In newer versions of Node.js it is no plain field, but a small function of the engine */
const stackOf = e => { try { const d = own(e, 'stack'); return d && 'value' in d ? d.value : d && d.get && isNativeError(e) ? e.stack : peek(e, 'stack'); } catch { return undefined; } };
/** File and line. The line that runs now knows it, except if nothing of ours runs: then the text of the exception does */
function whereOf(e, isThing) {
  const list = isThing ? linesOf(e) : [];
  if (cur !== top && cur.at) {
    const s = placeOf(cur.at), mine = list.find(q => q[0] === s[2]);
    return mine && mine[1] >= s[3] && mine[1] <= s[5] ? mine : [s[2], s[3]];
  }
  return list[0] || [-1, 0];
}
/** An import that did not work. Node.js puts the line before the message, and there it takes our text of the line. We put the original line there */
function repair(e) {
  const t = stackOf(e), m = typeof t === 'string' && /^((?:file:\/\/)?(\/[^\n]*)):(\d+)\n([^\n]*)\n( *)(\^+)/.exec(t), f = m && files.get(fromUrl(m[1]));
  if (f === undefined || f === null || f === false || !m[4].includes('_cj_')) return;
  const col = columnOf(f, +m[3], m[5].length + 1);
  try { e.stack = `${m[1]}:${m[3]}\n${texts[f].source.split('\n')[m[3] - 1] || ''}\n${' '.repeat(Math.max(0, col - 1))}${m[6]}${t.slice(m[0].length)}`; } catch { /* it is frozen */ }
}
/** A file or a name that an import wants is not there. Which line asked for it, and what is there? { at: [file, line], more } */
function filesOf(e, more, at) {
  const t = peek(e, 'message'), code = more.code || '';
  if (typeof t !== 'string' || t.startsWith('Maximum call stack')) return null;      // no room left: do as little as possible
  const stack = stackOf(e);
  let g, out = null, from;
  const file = u => files.get(fromUrl(u)), line = (f, test) => { const k = Object.keys(texts[f].imports = texts[f].imports || importsOf(texts[f].source)).find(q => test(q)); return k ? [f, texts[f].imports[k]] : [f, 1]; };
  const near = p => { try { return fs.readdirSync(path.dirname(p)).filter(n => !n.startsWith('.')).slice(0, 300); } catch { return []; } };
  if ((g = /^The requested module '(.+?)' does not provide an export named '(.+?)'/.exec(t) || /^Named export '(.+?)' not found\. The requested module '(.+?)' is a CommonJS/.exec(t))) {
    const [spec, name] = g[0].startsWith('The') ? [g[1], g[2]] : [g[2], g[1]], h = typeof stack === 'string' && /^((?:file:\/\/)?\/[^\n]*):(\d+)\n/.exec(stack), f = h && file(h[1]);
    out = { more: { spec, wants: name } };
    if (f !== undefined && f !== null && f !== false) { out.at = [f, +h[2]]; const to = /^[./]/.test(spec) ? files.get(path.resolve(path.dirname(texts[f].file), spec)) : undefined; if (to !== undefined) out.more.gives = exportsOf(texts[to].source, g[0].startsWith('The')); if (to !== undefined) out.more.to = to; }
  } else if (/^ERR_MODULE_NOT_FOUND$|^MODULE_NOT_FOUND$|^ERR_UNSUPPORTED_DIR_IMPORT$/.test(code) && (g = /'([^']+)'(?:.* imported from (.+))?/.exec(t.split('\n')[0]))) {
    from = g[2] !== undefined ? file(g[2]) : at[0] >= 0 ? at[0] : undefined;
    if (from === undefined) return null;
    const home = path.dirname(texts[from].file), want = path.resolve(home, fromUrl(g[1])), own_ = /^[./]|^file:/.test(g[1]);
    out = { more: own_ ? { near: near(want), want: path.basename(want), folder: existsSync(path.dirname(want)) ? 1 : 0 } : {} };
    if (g[2] !== undefined) out.at = line(from, q => (own_ ? /^[./]|^file:/.test(q) && path.resolve(home, fromUrl(q)) === want : q === g[1] || q.startsWith(g[1] + '/')));
    if (own_ && out.at && out.at[1]) out.more.spec = Object.keys(texts[from].imports).find(q => /^[./]/.test(q) && path.resolve(home, q) === want);
  }
  return out;
}
const parse = source => { try { return acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true }).body; } catch { return []; } };
const importsOf = source => Object.fromEntries(parse(source).filter(n => n.source).map(n => [n.source.value, n.loc.start.line]).reverse());
/** The names that a file gives to others: [name, line] */
function exportsOf(source, isModule) {
  const out = [], name = q => (q.name === undefined ? q.value : q.name);
  if (!isModule) return out;
  for (const n of parse(source)) {
    if (n.type === 'ExportDefaultDeclaration') out.push(['default', n.loc.start.line]);
    if (n.type !== 'ExportNamedDeclaration') continue;
    for (const s of n.specifiers) out.push([name(s.exported), s.loc.start.line]);
    const d = n.declaration;
    if (d) for (const q of d.declarations || [d]) if (q.id && q.id.name) out.push([q.id.name, q.loc.start.line]);
  }
  return out.slice(0, 200);
}
function linesOf(e) {
  let t;
  try { t = stackOf(e); if (t === UNSURE) t = e.stack; } catch { return []; }
  const out = [];
  if (typeof t === 'string') for (const l of t.split('\n')) { const m = /(?:\(|at (?:async )?)(?:file:\/\/)?(\/[^()]*):(\d+):(\d+)\)?$/.exec(l), f = m && files.get(m[1]); if (f !== undefined && f !== null) out.push([f, +m[2], +m[3]]); }
  return out;
}
const placeOf = k => sites[k] || [0, 0, 0, 0, 0, 0];
const sites = [];

/** Error.stack: our own lines are left out, and the columns are the ones of the original text */
function cleanStack(frames) {
  let mine = false;
  for (const f of frames) { const n = f.getFileName(); if (n && (n === __filename || files.has(n.startsWith('file:') ? fromUrl(n) : n))) { mine = true; break; } }
  if (!mine) return frames;
  return frames.filter(f => f.getFileName() !== __filename).map(f => {
    let n = f.getFileName();
    if (n && n.startsWith('file:')) n = fromUrl(n);
    const at = n ? files.get(n) : undefined;
    if (at === undefined) return f;
    const line = f.getLineNumber(), old = f.getColumnNumber(), col = columnOf(at, line, old);
    const name = s => (typeof s === 'string' ? s.replace(/_cj_o\.([\w$]+)/g, (_, k) => madeAs[k] || k) : s);
    return new Proxy(f, { get(t, p) { if (p === 'getColumnNumber') return () => col; if (p === 'getFunctionName') return () => name(t.getFunctionName()); if (p === 'toString') return () => name(t.toString().replace(`:${line}:${old}`, `:${line}:${col}`)); const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; } });
  });
}
const madeAs = Object.create(null);                            // exports.total = () => …: Node.js calls it "exports.total" in its messages
const fromUrl = u => { try { return fileURLToPath(u); } catch { return u; } };
/** The changed line has more in it. We count: it is the third "price" in this line, so it is also the third one in the original line */
function columnOf(file, line, col) {
  const t = texts[file], a = (t.lines = t.lines || t.text.split('\n'))[line - 1] || '', b = (t.old = t.old || t.source.split('\n'))[line - 1] || '';
  const called = /_cj_c\(\d+,([\w$]+)\)$/.exec(a.slice(0, col - 1));
  if (called) col -= called[1].length + 1;                     // f() became _cj_c(5,f)(): the place is the name
  const word = /^[\w$]+|^\.[\w$#]+|^\s*./.exec(a.slice(col - 1));
  if (!word) return Math.min(col, b.length);
  const notes = /_cj_w\((\d+),([\w$]+)\)|_cj_imp\(\d+,\(\)=>[\w$]+|_cj_h\([^()]*\)|_cj_in\(\d+,\[[^\]]*\]/g;       // here our text says a name one more time
  const hooks = /_cj_\w+(\(\d+,"[^"]*",)?|"use strict"/g, w = word[0], plain = a.slice(0, col - 1).replace(notes, (m, k, name) => (k && (info[k] || {}).name !== name ? m : ' '.repeat(m.length))).replace(hooks, m => ' '.repeat(m.length)), is = /[\w$]$/.test(w), dot = w[0] === '.', find = (s, from) => { for (let i = s.indexOf(w, from); i >= 0; i = s.indexOf(w, i + 1)) if (!is || ((dot || !/[\w$]/.test(s[i - 1] || ' ')) && !/[\w$]/.test(s[i + w.length] || ' '))) return i; return -1; };
  let n = 0;
  for (let i = find(plain, 0); i >= 0; i = find(plain, i + 1)) n++;
  let at = find(b, 0);
  while (n-- > 0 && at >= 0) { const next = find(b, at + 1); if (next < 0) break; at = next; }
  if (at >= 0 && dot && w.length > 1) { let begin = 0; for (let i = 1; i < line; i++) begin = t.source.indexOf('\n', begin) + 1; if (!afterCall(t.source, begin + at)) at++; }
  return at < 0 ? b.search(/\S/) + 1 || 1 : at + 1;
}
/** Node.js points to the name in a.b.c, but to the point in a().b.c: is there a call before this point? */
function afterCall(s, i) {
  for (;;) {
    while (i > 0 && /\s/.test(s[i - 1])) i--;
    const c = s[i - 1];
    if (c === ')' || c === ']') { let deep = 0; do { i--; if (/[)\]}]/.test(s[i])) deep++; else if (/[([{]/.test(s[i])) deep--; } while (i > 0 && deep); if (c === ')') return /[\w$)\]]/.test(s[i - 1] || ''); continue; }
    if (!/[\w$]/.test(c || '')) return false;
    while (i > 0 && /[\w$#]/.test(s[i - 1])) i--;
    while (i > 0 && /\s/.test(s[i - 1])) i--;
    if (s[i - 1] !== '.') return false;
    i--;
  }
}

// ---------------------------------------------------------------- a long run: the older part is thrown away. The new part begins with the calls that are open now

function restart() {
  full = false;
  flush();
  closeSync(tape); renameSync(TAPE, TAPE + '.old'); tape = openSync(TAPE, 'w');
  part++; count = 0;
  const chain = [];
  for (let c = cur; c && c !== top; c = c.back === c ? null : c.back) chain.unshift(c);
  buf = 'R\n' + buf;
  for (const m of modules.values()) if (!chain.includes(m)) { open(m); add(`l${m.id}\t1\n`); }
  for (const c of chain) open(c);
}
function open(c) {
  c.part = part;
  add(`e${c.id}\t${c.site}\t${c.outer ? c.outer.id : 0}\n`);
  const s = info[c.site], all = new Map();
  if (s.params && c.values) s.params.forEach((p, i) => all.set(p.replace(/^\.\.\./, ''), c.values[i]));
  if (c.lets) for (const [n, x] of c.lets) all.set(n, x);
  for (const [n, x] of all) { const w = val(x); if (w[0] !== 'k') add(`N${n}\t${w}\n`); }
}
function reopen(c) { if (c.outer && c.outer.part !== part) { open(c.outer); add(`l${c.outer.id}\t1\n`); } open(c); add(`r${cur.id}\n`); }

// ---------------------------------------------------------------- loading files of the project

const acorn = (() => { try { return require('internal/deps/acorn/acorn/dist/acorn'); } catch { console.error('Code Journey: this Node.js has no reader for JavaScript inside. Please use Node.js 18 or newer.'); process.exit(1); } })();
let siteCount = 0, wrongText = null;
const LEFT_OUT = new Set(['node_modules', 'bower_components', '.journey', '.git', '.yarn', '.next', '.nuxt']);
function isOurs(file) {
  if (!file || !file.startsWith(root + path.sep) || file.startsWith(__dirname + path.sep)) return false;
  return !file.slice(root.length + 1).split(path.sep).slice(0, -1).some(p => LEFT_OUT.has(p));
}
/** TypeScript: Node.js takes the types out and puts spaces there, so every letter stays at its place. Before that, we change the few things that are more than types: see types.js */
const isTypes = file => /\.[cm]?ts$/.test(file);
function prepare(text, file) { const { text: t, added } = moreThanTypes(acorn, text.replace(/^\ufeff/, '')); return { text: strip(t, file), added }; }
function strip(text, file) {
  const save = process.emitWarning;
  process.emitWarning = () => {};
  try { return require('internal/modules/typescript').stripTypeScriptModuleTypes(text, file).replace(/\n\n\/\/# sourceURL=.*$/, ''); } catch (e) {
    const m = /^[^\n]*?:(\d+)\n/.exec(e.stack || '');            // the types are wrong, or there is an enum: more than types
    if (!wrongText) wrongText = { e, file, line: m ? +m[1] : 1, text, code: e.code };
    throw e;
  } finally { process.emitWarning = save; }
}
const looksLikeModule = text => { try { return acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true }).body.some(n => /^(Import|Export)/.test(n.type)); } catch { return false; } };
/** The text of an own file -> the text that notes everything. shown: what the person wrote, with the types */
function change(source, file, isModule, shown = source, added = []) {
  if (source.length > 200000 && source.length / source.split('\n').length > 400) return null;      // made by a machine: a bundle
  const n = files.has(file) ? files.get(file) : files.size;
  source = source.replace(/^\ufeff/, ''); shown = shown.replace(/^\ufeff/, '');
  const c = new Change(acorn, source, n, path.basename(file).replace(/\.[cm]?[jt]s$/, ''), isModule, { added, wrote: shown, next: () => ++siteCount, raw, globals, info, made: (k, name) => { madeAs[k] = name; }, origin: (k, src, start, end) => { origins[k] = [src, start, end]; } }), out = c.whole();
  for (const s of out.sites) { if (s[7] === 'class') info[s[0]].ctor = s[9].ctor; if (s[9].module) info[s[0]].module = s[9].module; sites[s[0]] = s.slice(0, 7); }
  files.set(file, n);
  texts[n] = { source: shown, text: out.text, file };
  writeSync(sitesFile, [['F', n, file, shown], ...out.sites].map(s => stringify(s) + '\n').join(''));
  return out;
}
function install() {
  let bad = null;                                              // where our own reader found a mistake
  const compile = Module.prototype._compile;
  Module.prototype._compile = function (content, file, ...rest) {
    if (!isOurs(file)) { if (/node_modules/.test(file)) touch(); return compile.call(this, content, file, ...rest); }
    let c = null, shown = content, added;
    if (isTypes(file)) { ({ text: content, added } = prepare(content, file)); rest[0] = rest[0] === 'module-typescript' || (rest[0] !== 'commonjs-typescript' && looksLikeModule(content)) ? 'module' : 'commonjs'; }
    try { bad = null; c = change(content, file, rest[0] === 'module', shown, added); } catch (e) { if (!(e instanceof SyntaxError) && !(e instanceof RangeError)) throw e; bad = e.loc || null; }          // a mistake in the text: Node.js explains it better than we do
    if (!c) return wrong(file, content, bad, () => compile.call(this, content, file, ...rest));
    if (rest[0] === 'module') return compile.call(this, c.text, file, ...rest);
    const me = h_in(c.site, [], null, 0);
    try { return compile.call(this, c.text, file, ...rest); } catch (e) { throw h_xx(e, me); } finally { h_out(me); }
  };
  const { translators } = require('internal/modules/esm/translators'), load = translators.get('module');
  const nameOf = url => (url.startsWith('file:') ? fromUrl(url.replace(/[?#].*$/, '')) : '');
  translators.set('module', function (url, given, ...rest) {
    const file = nameOf(url), box = given && typeof given === 'object' && !ArrayBuffer.isView(given) && !(given instanceof ArrayBuffer) && 'source' in given, source = box ? given.source : given;      // newer versions give an object that holds the text
    if (!isOurs(file)) { if (/node_modules/.test(file)) touch(); return load.call(this, url, given, ...rest); }
    let t = typeof source === 'string' ? source : Buffer.from(source.buffer || source, source.byteOffset || 0, source.byteLength).toString('utf8'), use = text => { if (!box) return text; given.source = text; return given; };
    let c = null, shown = t, added;
    if (isTypes(file)) { shown = readFileSync(file, 'utf8'); ({ text: t, added } = prepare(shown, file)); }
    try { bad = null; c = change(t, file, true, shown, added); } catch (e) { if (!(e instanceof SyntaxError) && !(e instanceof RangeError)) throw e; bad = e.loc || null; }
    return c ? load.call(this, url, use(c.text), ...rest) : wrong(file, t, bad, () => load.call(this, url, use(source), ...rest));
  });
  // A file without import and export that is loaded by "import": it goes the way of require(), where we wait for it
  // TypeScript with import and export: we take the types out ourselves, see above
  const typed = translators.get('module-typescript');
  if (typed) translators.set('module-typescript', function (url, ...rest) { return (isOurs(nameOf(url)) ? translators.get('module') : typed).call(this, url, ...rest); });
  for (const kind of ['commonjs', 'commonjs-typescript']) {
    const old = translators.get(kind);
    if (old) translators.set(kind, function (url, given, ...rest) { if (given && typeof given === 'object' && 'source' in given && isOurs(nameOf(url))) { given.source = null; return translators.get('commonjs').old.call(this, url, given, ...rest); } return old.call(this, url, given, ...rest); });
    if (old) translators.get(kind).old = old;
  }
  // import './cart' and import './cart.js' in a TypeScript project mean ./cart.ts. Node.js alone does not know this
  if (typeof Module.registerHooks === 'function' && isTypes(target)) Module.registerHooks({ resolve(name, about, next) {
    try { return next(name, about); } catch (e) {
      const from = about.parentURL && about.parentURL.startsWith('file:') ? nameOf(about.parentURL) : '';
      if (!/^\.\.?\//.test(name) || !isOurs(from)) throw e;
      const f = path.resolve(path.dirname(from), name), found = [f + '.ts', f + '.mts', f.replace(/\.([cm]?)js$/, '.$1ts'), path.join(f, 'index.ts')].find(x => x !== f && existsSync(x));
      if (!found) throw e;
      return next('./' + path.relative(path.dirname(from), found), about);
    }
  } });
}
function wrong(file, text, bad, f) {
  const note = e => { if (e instanceof SyntaxError) { const m = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(\\d+)`).exec(e.stack || ''); wrongText = { e, file, line: m ? +m[1] : bad ? bad.line : 1, text, col: m ? -1 : bad ? bad.column : 0 }; } return e; };
  try { const r = f(); return r && typeof r.then === 'function' ? r.catch(e => { throw note(e); }) : r; } catch (e) { throw note(e); }
}

// ---------------------------------------------------------------- the beginning and the end

function touch() { if (touch.done) return; touch.done = true; writeFileSync(path.join(folder, 'run.touched'), ''); }      // the program changes something outside, like a file. Then nobody may run it a second time without asking

/** Library functions that change none of the things that they get, and the ones that change something outside */
function learn() {
  const all = (o, names) => { for (const n of names || Object.getOwnPropertyNames(o)) { const d = own(o, n); if (d && typeof d.value === 'function') pure.add(d.value); } };
  all(Math); all(JSON); all(Number); all(String); all(String.prototype); all(Number.prototype); all(BigInt.prototype); all(Boolean.prototype); all(Date); all(RegExp.prototype, ['toString']); all(Symbol); all(console);
  all(Object, ['keys', 'values', 'entries', 'is', 'getPrototypeOf', 'hasOwn', 'fromEntries', 'getOwnPropertyNames', 'isFrozen', 'create']); all(Object.prototype); all(Array, ['isArray', 'of', 'from']);
  all(Array.prototype, ['at', 'concat', 'every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flat', 'flatMap', 'forEach', 'includes', 'indexOf', 'join', 'keys', 'lastIndexOf', 'map', 'reduce', 'reduceRight', 'slice', 'some', 'toString', 'values', 'entries', 'toSorted', 'toReversed', 'toSpliced', 'with']);
  all(Map.prototype, ['get', 'has', 'keys', 'values', 'entries', 'forEach']); all(Set.prototype, ['has', 'keys', 'values', 'entries', 'forEach']); all(Date.prototype, Object.getOwnPropertyNames(Date.prototype).filter(n => /^(get|to)/.test(n)));
  for (const f of [Number, String, Boolean, BigInt, Symbol, parseInt, parseFloat, isNaN, isFinite, Array, Object, Date, Error, TypeError, RangeError, Map, Set, setTimeout, setInterval, setImmediate, clearTimeout, clearInterval, Promise.resolve, Promise.all, structuredClone, encodeURIComponent, decodeURIComponent]) if (f) pure.add(f);
  for (const o of [Math, Number, Object, Array, Array.prototype, Map.prototype, Set.prototype, Number.prototype, String, String.prototype, Date, Date.prototype, Symbol, Object.prototype, console]) for (const n of Object.getOwnPropertyNames(o)) { const d = own(o, n); if (d && typeof d.value === 'function' && !/^(match|matchAll|replace|replaceAll|search|split|sort)$/.test(n)) quick.add(d.value); }
  const outside = { fs: /^(write|append|unlink|rm|mkdir|rename|copy|cp|link|symlink|truncate|ftruncate|chmod|chown|createWriteStream|utimes|mkdtemp)/, 'fs/promises': /^(write|append|unlink|rm|mkdir|rename|copy|cp|link|symlink|truncate|chmod|chown|utimes|mkdtemp)/, child_process: /./, net: /^(connect|createConnection|createServer)$/, http: /^(request|get|createServer)$/, https: /^(request|get|createServer)$/, dgram: /^createSocket$/, worker_threads: /^Worker$/, cluster: /^fork$/ };
  const load = Module._load;
  Module._load = function (name, ...rest) { const r = load.call(this, name, ...rest), n = typeof name === 'string' ? name.replace(/^node:/, '') : ''; if (outside[n]) for (const q of Object.getOwnPropertyNames(r)) { const d = own(r, q); if (d && typeof d.value === 'function' && outside[n].test(q)) changing.add(d.value); } return r; };
  for (const q of Object.getOwnPropertyNames(fs)) if (outside.fs.test(q) && typeof fs[q] === 'function') changing.add(fs[q]);
  if (typeof fetch === 'function') changing.add(fetch);
}

function print(stream, letter) {                               // what the program prints
  const write = stream.write;
  stream.write = function (chunk, encoding, done) {
    if (on && (typeof chunk === 'string' || chunk instanceof Uint8Array)) { const t = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(); for (let i = 0; i < Math.min(t.length, 20000); i += 2000) add(letter + stringify(t.slice(i, i + 2000)) + '\n'); }
    return write.call(this, chunk, encoding, done);
  };
  defineProperty(stream, 'write', { enumerable: false });
}

/** Nobody caught it. We write the message like Node.js does, but with the original text of the line */
function farewell(e) {
  const isError = typeof e === 'object' && e !== null && (isNativeError(e) || e instanceof NativeError), at = isError ? linesOf(e)[0] : null;
  let t = '';
  if (wrongText && wrongText.e === e) t = (wrongText.col >= 0 ? `file://${wrongText.file}:${wrongText.line}\n${wrongText.text.split('\n')[wrongText.line - 1] || ''}\n${' '.repeat(wrongText.col)}^\n\n` : '') + String(e.stack) + '\n';
  else {
    if (at) { const l = texts[at[0]].source.split('\n')[at[1] - 1] || ''; t += `${texts[at[0]].file}:${at[1]}\n${l}\n${' '.repeat(Math.max(0, at[2] - 1))}^\n\n`; } else if (!isError) t += 'node:internal/process\n            throw\n            ^\n\n';
    if (isError) t += util.inspect(e) + '\n'; else t += `Uncaught:\n${util.inspect(e)}\n(Use \`node --trace-uncaught ...\` to show where the exception was thrown)\n`;
  }
  try { writeSync(2, `${t}\nNode.js ${process.version}\n`); } catch { /* nobody reads it */ }
}

const globals = new Set([...Object.getOwnPropertyNames(globalThis), 'require', 'module', 'exports', '__filename', '__dirname']);
function start() {
  const file = path.resolve(target);
  for (const n of ['stdout', 'stderr']) print(process[n], n === 'stdout' ? 'P' : 'E');
  const hooks = { at: h_at, s: h_s, g: h_g, v: h_v, e: h_e, n: h_n, un: h_un, o: h_o, x: h_x, it2: h_it2, keep: h_keep, nil: h_nil, nil2: h_nil2, fst: h_fst, a: h_a, i: h_i, oo: h_oo, xo: h_xo, w: h_w, w2: h_w2, su: h_su, q: h_q, qk: h_qk, fi: h_fi, c: h_c, m: h_m, mp: h_mp, mk: h_mk, key: h_key, nw: h_nw, cs: h_cs, r: h_r, t: h_t, f: h_f, br: h_br, l: h_l, case: h_case, mark: h_mark, in: h_in, b: h_b, bo: h_bo, out: h_out, xx: h_xx, h: h_h, y: h_y, yd: h_yd, aw: h_aw, z: h_z, it: h_it, may: h_may, ds: h_ds, ai: h_ai, k: h_k, imp: h_imp };
  for (const n in hooks) defineProperty(globalThis, '_cj_' + n, { value: hooks[n] });
  learn();

  // a function that shows its own text must show the text that the person wrote
  const show = { toString() { const t = apply(codeOf, this, []); if (!t.includes('_cj_')) return t; const c = classes.get(this), m = c ? c.site : (/_cj_in\((\d+)/.exec(t) || [])[1], o = origins[m]; return o ? o[0].slice(o[1], o[2]).replace(/^static\s+/, '') : t; } }.toString;
  defineProperty(Function.prototype, 'toString', { value: show, writable: true, configurable: true, enumerable: false });
  functions.set(show, 'k"function toString"');
  const save = process.emitWarning;
  process.emitWarning = () => {};
  try {
    const { internalBinding } = require('internal/test/binding'), errorsOf = require('internal/errors');
    const old = errorsOf.prepareStackTraceCallback || errorsOf.prepareStackTrace;
    if (old) internalBinding('errors').setPrepareStackTraceCallback((g, e, frames) => { try { frames = cleanStack(frames); } catch { /* then with our lines */ } return old(g, e, frames); });
  } catch { /* another version of Node.js: the messages then show our own lines too */ } finally { process.emitWarning = save; }

  const input = own(process, 'stdin');
  if (input && input.get) defineProperty(process, 'stdin', { ...input, get() { if (!existsSync(path.join(folder, 'run.reads'))) writeFileSync(path.join(folder, 'run.reads'), ''); return input.get.call(this); } });
  process.on('SIGABRT', stopped);
  process.on('exit', () => { direct = true; flush(); });
  const leave = process.reallyExit;
  process.reallyExit = function (n) { add(`.${n || 0}\n`); flush(); on = false; return leave.call(process, n); };
  const fatal = process._fatalException;
  process._fatalException = function (e, fromPromise) {
    const n = thrown(e);
    if (fatal.call(this, e, fromPromise)) return true;         // the program handles it itself
    add(`X${n}\n`);
    if (wrongText && wrongText.e === e) { const { file: f, line, text } = wrongText; writeFileSync(path.join(folder, 'run.syntax'), stringify([f, line, wrongText.code === 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX' ? `${e.message.replace(/^TypeScript | is not supported in strip-only mode$/g, '')} is more than a type, and Node.js cannot run it. I follow TypeScript with the help of Node.js, so I cannot follow this file yet.` : e.message, text.split('\n')[line - 1] || '', 'SyntaxError'])); }
    farewell(e);
    process.reallyExit(process.exitCode || 1);
    return true;
  };

  install();
  for (const f of [__filename, path.join(__dirname, 'change.js')]) delete require.cache[f];
  process.argv.splice(1, 4, file);
  process.execArgv = process.execArgv.filter(a => !/^--(expose-internals|no-memory-reducer|stack-size)/.test(a));
  Module.runMain(file);
}
start();
