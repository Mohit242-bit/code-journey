'use strict';
// Small helpers for the meanings of error messages. Python, JavaScript and Java use them.
const AN = t => (/^[aeiou]/i.test(t) ? 'an ' : 'a ') + t;
const count = (n, w) => `${n} ${w}${Number(n) === 1 ? '' : 's'}`;
const low = t => String(t).trim().toLowerCase();

/** At most one letter is different, too much, or missing. Or two letters changed places */
function close(a, b) {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 3) return false;
  let i = 0, j = 0; while (a[i] !== undefined && a[i] === b[i]) i++; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1 || (a.length === b.length && a.length - i - j === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
}
/** userName and user_name, Tom and tom, adress and address */
const similar = (a, b) => a !== b && (low(a).replace(/[_\s-]/g, '') === low(b).replace(/[_\s-]/g, '') || close(low(a), low(b)));
/** Which of these names looks almost like this one? */
const nearName = (name, names) => names.find(q => q !== name && low(q) === low(name)) || names.find(q => similar(name, q)) || '';

/** Is there a key that looks almost the same?  "Tom" and "tom", 1 and "1" */
function nearKey(m, o, key, e) {
  if (!key || o.kind !== 'dict') return null;
  const v = m.d.parse(key);
  for (const f of m.d.fields(o, e, 500)) {
    const k = m.d.parse(m.t.words[f.key]);
    if (v.plain !== undefined && k.plain !== undefined && k.plain !== v.plain && (low(k.plain) === low(v.plain) || close(low(k.plain), low(v.plain)))) return { key: f.key, text: `, but there is ${k.text}` };
    if (v.plain !== undefined && k.plain === undefined && k.text === v.plain.trim()) return { key: f.key, text: `. It has the number ${k.text}, but the key here is the text ${v.text}` };
    if (v.plain === undefined && k.plain !== undefined && k.plain.trim() === v.text) return { key: f.key, text: `. It has the text ${k.text}, but the key here is the number ${v.text}` };
  }
  return null;
}
function twinLine(m, o, twin, e) {
  const q = m.r.follow({ object: o.id, key: twin.key, e })[0], by = q && q.site ? m.s.get(q.site) : null, from = !by ? 0 : by.kind === 'call' && by.args[0] ? by.args[0][1] : by.kind === 'item' ? by.key : 0;
  if (from && m.s.get(from).kind !== 'const') m.further.unshift(...m.r.ofSite(from, m.p.fieldAt(o, twin.key, e).event + 1, q.call));       // where does the similar key come from?
  if (q) m.stops.push({ ...q, kind: 'setting', made: false, why: `the similar key ${m.d.keyText(m.t.words[twin.key], e)} is put in here` });
}

/** settings.get("height") gives None (undefined, null), because there is no such key */
function noKey(m) {
  const last = m.stops[m.stops.length - 1], at0 = last && last.kind === 'library_gave' && last.lib === 'get' && last.site ? m.s.get(last.site) : null, s = at0 && at0.kind !== 'call' && at0.from ? m.s.get(at0.from) : at0;
  if (!s || !s.method || !s.args.length) return;
  const at = { e: last.event, call: last.call }, o = m.d.objectOf(m.raw(s.of, at) || 'u'), key = m.raw(s.args[0][1], at);
  if (!o || o.kind !== 'dict' || !key || (m.t.known.has(key) && m.p.fieldAt(o, m.t.known.get(key), last.event))) return;
  const twin = nearKey(m, o, key, last.event);
  Object.assign(last, { kind: 'setting', why: `${m.text(s.of)} has no key ${m.d.keyText(key, last.event)}${twin ? twin.text : ''}, so get() gives ${m.lang.nothing}` });
  const way = s.args[0] && m.s.get(s.args[0][1]).kind !== 'const' ? m.r.ofSite(s.args[0][1], last.event, last.call) : [];       // the key is strange: where does it come from?
  if (way.some(q => q.made)) { last.made = false; m.stops.push(...way); }
  if (twin) twinLine(m, o, twin, last.event);
}

module.exports = { AN, count, low, close, similar, nearName, nearKey, twinLine, noKey };
