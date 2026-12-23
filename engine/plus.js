'use strict';
// The containers of the C++ library (std::string, vector, map …): how they lie in the memory, and what is in them.
// Everybody wants to see [1, 2, 3], and not three pointers. This is the layout of the GNU library, the normal one on Linux.
const { typeOf, sizeOf, typeArguments, members } = require('./dwarf');

const KINDS = [
  [/^basic_string</, 'string'], [/^basic_string_view</, 'view'], [/^vector<bool/, 'bits'], [/^vector</, 'vector'], [/^initializer_list</, 'short_list'], [/^span</, 'span'], [/^array</, 'array'],
  [/^deque</, 'deque'], [/^list</, 'list'], [/^forward_list</, 'forward_list'], [/^(multi)?(map|set)</, 'tree'], [/^unordered_(multi)?(map|set)</, 'hash'],
  [/^(stack|queue|priority_queue)</, 'adapter'], [/^optional</, 'optional'], [/^atomic</, 'atomic'], [/^(__normal_iterator|_List_(const_)?iterator|_Rb_tree_(const_)?iterator|_Node_(const_)?iterator|_Fwd_list_(const_)?iterator|_Deque_iterator)</, 'iterator'],
  [/^function</, 'function'], [/^variant</, 'variant'], [/^any$/, 'any'],
  [/^(basic_)?(i|o|io)?(f|string)?stream(<|$)|^(recursive_|shared_|timed_)?mutex$|^(j?thread|condition_variable(_any)?|random_device|mersenne_twister_engine.*|locale)$|^(lock_guard|unique_lock|scoped_lock)</, 'closed'],
];
const inStd = t => { for (let u = t.up; u; u = u.up) if (u.tag === 'namespace' && (u.name === 'std' || u.name === '__gnu_cxx')) return true; return false; };
/** Which kind of container is this type? null: a normal type */
function boxOf(t) {
  if (!t || t.tag !== 'struct') return null;
  if (t.box === undefined) { const k = t.name && inStd(t) ? KINDS.find(([p]) => p.test(t.name)) : null; t.box = k ? k[1] : null; }
  return t.box;
}
const isMap = t => /^(unordered_)?(multi)?map</.test(t.name);
/** The type of the things inside. For a map: of the values. */
function itemOf(t) {
  if (boxOf(t) === 'adapter') { const c = members(t).find(m => m.name === 'c'); return c ? itemOf(typeOf(c)) : null; }
  const a = typeArguments(t);
  return isMap(t) ? a[1] : a[0];
}
/** The normal short name of a type, for example vector<string> */
function shortName(t) {
  const box = boxOf(t);
  if (box === 'string') return 'string';
  const { nameOf } = require('./dwarf'), a = typeArguments(t), n = isMap(t) ? 2 : 1, base = t.name.split('<')[0];
  return a.length ? `${base}<${a.slice(0, n).map(x => (x ? nameOf(x) : 'void')).join(', ')}>` : base;
}

const word = (m, a) => { const b = m.read(a, 8); return b ? Number(b.readBigUInt64LE(0)) : null; };
const pairOf = (addr, t) => { const [k, v] = typeArguments(t), at = up(addr + sizeOf(k), alignOf(v)); return { key: { addr, type: k }, addr: at, type: v }; };
const up = (a, n) => Math.ceil(a / n) * n;
/** Do the objects of this class know their real class? (It has virtual functions.) */
const hasTable = t => !!t && t.tag === 'struct' && (t.hasVirtual || t.kids.some(k => k.tag === 'base_class' && hasTable(typeOf(k))));
function alignOf(t) {
  if (!t) return 1;
  if (t.tag === 'struct' || t.tag === 'union') return boxOf(t) ? 8 : hasTable(t) ? 8 : Math.max(1, ...members(t).map(m => alignOf(typeOf(m))));
  if (t.tag === 'array') return alignOf(typeOf(t));
  return Math.min(16, sizeOf(t));
}

/** The things in a container. count is null if the memory does not tell it (yet).
 *  @returns {{count: number|null, items: {addr: number, type: any, key?: {addr: number, type: any}, node?: number}[]}} */
function contents(m, addr, t, most = 20) {
  const box = boxOf(t), type = itemOf(t), size = type ? sizeOf(type) : 1, none = { count: null, items: [] }, items = [], count = n => (n === null || n < 0 || n > 1e9 ? null : n);
  const row = (from, n) => { for (let i = 0; i < Math.min(n, most); i++) items.push({ addr: from + i * size, type }); return { count: n, items, from }; };
  switch (box) {
    case 'vector': case 'span': case 'short_list': {
      const a = word(m, addr), b = word(m, addr + 8);
      if (a === null || b === null) return none;
      const n = count(box === 'vector' ? (b - a) / size : b);
      return n === null || !Number.isInteger(n) ? none : row(a, n);
    }
    case 'array': { const n = Math.floor(sizeOf(t) / size); return row(addr, n); }
    case 'deque': {
      const cur = word(m, addr + 16), last = word(m, addr + 32), node = word(m, addr + 40), end = word(m, addr + 48), endFirst = word(m, addr + 56), endNode = word(m, addr + 72), each = Math.max(1, Math.floor(512 / size));
      if ([cur, last, node, end, endFirst, endNode].includes(null)) return none;
      const n = count((last - cur) / size + ((endNode - node) / 8 - 1) * each + (end - endFirst) / size);
      if (n === null) return none;
      for (let i = 0, at = cur, stop = last, nd = node; i < Math.min(n, most); i++) { items.push({ addr: at, type }); at += size; if (at >= stop) { nd += 8; at = word(m, nd); if (at === null) break; stop = at + each * size; } }
      return { count: n, items };
    }
    case 'list': case 'forward_list': {
      const twice = box === 'list', n = twice ? count(word(m, addr + 16)) : 0;
      let p = word(m, addr), k = 0;
      if (p === null || n === null) return none;
      for (; p && p !== addr && k < 100000 && (!twice || k < Math.min(n, most)); k++) { if (k < most) items.push({ addr: up(p + (twice ? 16 : 8), alignOf(type)), type, node: p }); p = word(m, p); }
      return { count: twice ? n : k, items };
    }
    case 'tree': {
      const n = count(word(m, addr + 40)), left = a => word(m, a + 16), right = a => word(m, a + 24);
      let p = word(m, addr + 24);
      if (n === null || p === null) return none;
      for (let k = 0; k < Math.min(n, most) && p; k++) {       // in the order of the keys, like a loop over the map
        items.push({ ...(isMap(t) ? pairOf(p + 32, t) : { addr: p + 32, type: typeArguments(t)[0] }), node: p });
        if (right(p)) { p = right(p); for (let s = 0; left(p) && s < 100; s++) p = left(p); } else { let q = word(m, p + 8), s = 0; while (q && p === right(q) && s++ < 100) { p = q; q = word(m, q + 8); } p = q; }
        if (p === addr + 8) break;
      }
      return { count: n, items };
    }
    case 'hash': {
      const n = count(word(m, addr + 24));
      let p = word(m, addr + 16);
      if (n === null || p === null) return none;
      const key = typeArguments(t)[0], room = isMap(t) ? Math.max(alignOf(key), alignOf(type)) : alignOf(key);
      for (let k = 0; k < Math.min(n, most) && p; k++) { const at = up(p + 8, room); items.push({ ...(isMap(t) ? pairOf(at, t) : { addr: at, type: key }), node: p }); p = word(m, p); }
      return { count: n, items };
    }
    case 'adapter': { const c = members(t).find(x => x.name === 'c'); return c ? contents(m, addr + (c.offset || 0), typeOf(c), most) : none; }
    default: return none;
  }
}

/** Which place in a container tells how many things are in it? For a smart pointer or an iterator: the pointer itself. */
const wordOf = t => ({ vector: 8, string: 8, view: 0, deque: 48, list: 16, tree: 40, hash: 24, optional: sizeOf(itemOf(t)) }[boxOf(t)] ?? (boxOf(t) === 'adapter' ? adapterWord(t) : 0));
function adapterWord(t) { const c = members(t).find(m => m.name === 'c'), k = c && typeOf(c); return k && boxOf(k) !== 'adapter' ? (c.offset || 0) + wordOf(k) : 0; }

/** The text of a std::string or string_view: { text, open, length }, or null if we do not know it. */
function textOf(m, addr, t, most = 80) {
  const view = boxOf(t) === 'view', at = word(m, addr + (view ? 8 : 0)), n = word(m, addr + (view ? 0 : 8));
  if (at === null || n === null || n > 1e9) return null;
  const b = n ? m.read(at, Math.min(n, most)) : Buffer.alloc(0);
  return b && { text: b.toString('utf8'), open: n > most, length: n, at };
}
const LISTS = new Set(['vector', 'bits', 'array', 'span', 'short_list', 'deque', 'list', 'forward_list', 'tree', 'hash', 'adapter']);

module.exports = { boxOf, itemOf, contents, textOf, shortName, isMap, inStd, hasTable, wordOf, LISTS };
