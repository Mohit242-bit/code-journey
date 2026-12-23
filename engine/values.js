'use strict';
// Shows the value of one event with the type that it has in the source: -3, 'a', 2.5, NULL
const { isChar, isFloat, isSigned, typeOf, members } = require('./dwarf');
const { isSecret } = require('./secrets');

function typeAt(j, i) {
  const call = j.calls[j.callOf[i]], code = j.rec.codes[j.rec.where[i]] - j.rec.base - 1;
  return call && call.die ? j.typeOfName(call, j.nameOf(i), code) : null;
}
// x.flag, where flag is only some bits wide: the program reads and writes all the bits around it too.
// Gives { type, value }, null if it is no bit field, or { value: null } if we cannot tell which bits it is.
function bitField(j, i) {
  const m = /^(.*?)\s*(?:->|\.)\s*(\w+)$/.exec(j.nameOf(i)), call = j.calls[j.callOf[i]];
  if (!m || !call || !call.die) return null;
  let box = j.typeOfName(call, m[1], j.rec.codes[j.rec.where[i]] - j.rec.base - 1);
  if (box && box.tag === 'pointer') box = typeOf(box);
  const all = box ? members(box) : [], at = all.findIndex(x => x.name === m[2]);
  if (at < 0 || !all[at].bitSize) return null;
  let first = at, last = at;
  while (first > 0 && all[first - 1].bitSize) first--;
  while (last + 1 < all.length && all[last + 1].bitSize) last++;
  const begin = all[first].bitOffset || 0, bit = (all[at].bitOffset || 0) - begin, wide = (all[last].bitOffset || 0) + all[last].bitSize - begin, type = typeOf(all[at]);
  if (wide > 8 * Math.min(8, j.rec.size[i])) return { type, value: null };
  const v = j.rec.big(i) >> BigInt(bit) & (1n << BigInt(all[at].bitSize)) - 1n;
  return { type, value: String(isSigned(type) ? BigInt.asIntN(all[at].bitSize, v) : v) };
}
function plain(bytes, type) {                                  // bytes of a simple value -> number or text
  const size = bytes.length;
  if (type && type.tag === 'pointer') { const p = Number(bytes.readBigUInt64LE(0)); return p ? { pointer: p } : { pointer: 0 }; }
  if (isFloat(type)) return size === 8 ? round(bytes.readDoubleLE(0)) : size === 4 ? round(bytes.readFloatLE(0)) : '?';
  let v = 0n;
  for (let q = Math.min(size, 8) - 1; q >= 0; q--) v = v << 8n | BigInt(bytes[q]);
  if (type && type.tag === 'enum') { const k = type.kids.find(x => x.tag === 'enumerator' && BigInt.asUintN(size * 8, BigInt(x.value)) === v); if (k) return { name: k.name }; }
  if (isChar(type)) return { char: Number(v), text: v >= 32n && v < 127n ? `'${String.fromCharCode(Number(v))}'` : v === 0n ? "'\\0'" : v === 10n ? "'\\n'" : String(BigInt.asIntN(8, v)) };
  if (!type || isSigned(type) || type.tag === 'enum') v = BigInt.asIntN(size * 8, v);
  if (type && type.encoding === 2) return v ? 'true' : 'false';
  return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v.toString();
}
const round = x => Number.isFinite(x) ? Number(x.toPrecision(7)) : String(x);

function show(j, i) {
  const r = j.rec, b = Buffer.alloc(8), size = Math.min(8, r.size[i]), type = typeAt(j, i);
  const bits = bitField(j, i);
  if (bits) return bits.value === null ? 'a part of ' + size + ' bytes' : bits.value;
  if (isChar(type) && isSecret(j.nameOf(i), '')) return 'hidden';
  b.writeUInt32LE(r.lo[i], 0); b.writeUInt32LE(r.hi[i], 4);
  const fits = type && (type.tag === 'pointer' ? size === 8 : type.size === size), v = plain(b.subarray(0, size), fits ? type : null);
  if (v && typeof v === 'object') return 'pointer' in v ? (v.pointer ? pointer(j, v.pointer) : 'NULL') : v.name || v.text;
  if (!fits && size === 8 && typeof v === 'number' && v > 0x500000000000) return pointer(j, v);
  return String(v);
}
function pointer(j, p) {
  const v = j.globalAt(p), b = j.blockAt(p);
  return v ? `→ ${v.name}` : b && b.freed >= 0 ? '→ memory that was given back' : '→ 0x' + p.toString(16);
}

module.exports = { show, plain, typeAt, bitField };
