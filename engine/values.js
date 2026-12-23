'use strict';
// Shows the value of one event with the type that it has in the source: -3, 'a', 2.5, NULL
const { isChar, isFloat, isSigned } = require('./dwarf');

function typeAt(j, i) {
  const call = j.calls[j.callOf[i]], code = j.rec.codes[j.rec.where[i]] - j.rec.base - 1;
  return call && call.die ? j.typeOfName(call, j.nameOf(i), code) : null;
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

module.exports = { show, plain, typeAt };
