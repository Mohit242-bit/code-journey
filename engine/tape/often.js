'use strict';
// Mistakes that people make often, in every language. Each rule only looks at what really happened in this run.
// m: the maker of the card. Its stops are the way of the bad value, and the stop with "made" gets the star.
const { OP } = require('./read');
const { similar } = require('./helpers');

const star = m => m.stops.find(q => q.made && !q.lost && q.line && q.file);
/** This line explains more than the others: it gets the star */
function better(m, stop) { for (const q of m.stops) q.made = false; m.stops.push({ kind: 'setting', made: true, ...stop }); return true; }
const placeOf = (m, site, event) => ({ step: event >= 0 ? m.p.stepOf[event] : -1, file: m.s.pathOf(site), line: site.line });
const shown = (m, stop) => m.d.text(stop.val, stop.event, stop.name, 40);

/** text.trim();   A text never changes. The function gives a new one, and this line does not keep it */
function thrownAway(m) {
  const { p, s } = m;
  for (const stop of m.stops) {
    if (!stop.name || !/^[sSr]/.test(stop.val || '') || !(stop.call >= 0) || !stop.site) continue;
    const fn = p.calls[stop.call].site, kind = /^[sS]/.test(stop.val) ? 'text' : /^r"'/.test(stop.val) ? '' : /^r"-?[\d.]+(E-?\d+)?"$/.test(stop.val) ? 'number' : /^r"\d{4}-|^r"\d\d:/.test(stop.val) ? 'date' : '';
    if (!kind) continue;
    for (const line of s.list) {
      const v = line && line.kind === 'line' && line.name === 'expr' && line.value ? s.get(line.value) : null, of = v && v.kind === 'call' && v.method && v.of ? s.get(v.of) : null;
      if (!of || s.text(of) !== stop.name || s.functionOf(line.id).id !== fn) continue;
      const e = p.lastAt(v.id, 1e15, stop.call, [OP.v]), raw = e >= 0 ? p.raw(m.t.val[e]) : null;
      if (e < stop.event || raw === stop.val || !raw || !(kind === 'text' ? /^[sS]/ : /^r/).test(raw) || m.r.valueOf(of.id, e, stop.call) !== stop.val) continue;
      return better(m, { why: `${v.name}() makes a new ${kind}, and this line does not keep it. ${stop.name} stays ${shown(m, stop)}`, ...placeOf(m, line, e) });
    }
  }
  return false;
}

/** self.money - n   The line calculates something, and nobody keeps the result */
function notKept(m) {
  const { p, s, r } = m;
  for (const stop of m.stops) {
    if (!stop.name || !stop.val || !(stop.event >= 0)) continue;
    for (const line of s.list) {
      const v = line && line.kind === 'line' && line.name === 'expr' && line.value ? s.get(line.value) : null, of = v && v.kind === 'math' && v.parts && v.parts.length === 2 && !v.augment ? s.get(v.parts[0]) : null;
      if (!of || !['name', 'attr', 'item'].includes(of.kind) || of.name !== stop.name.split('.').pop()) continue;
      const e = p.lastAt(v.id, 1e15, -1, [OP.v]), raw = e >= 0 ? p.raw(m.t.val[e]) : null;
      if (!raw || e < stop.event || r.valueOf(of.id, e, p.callAt(e)) !== stop.val) continue;
      return better(m, { why: `this line calculates ${m.d.text(raw, e, '', 40)}, but nobody keeps it. ${s.text(of)} stays ${shown(m, stop)}`, ...placeOf(m, line, e) });
    }
  }
  return false;
}

/** swap(x, y): the function only got the values. What it does with its own variables changes nothing outside */
function onlyCopy(m) {
  const { p, s, r } = m;
  for (const stop of m.stops) {
    if (!stop.name || !(stop.call >= 0) || !stop.made || !stop.val) continue;
    for (const c of p.calls) {
      if (c.parent !== stop.call || !c.own_ || c.via < 0 || c.at < stop.event || c.back || c.yields) continue;
      const up = s.get(m.t.a[c.via]), site = s.get(c.site), params = site.params || [];
      for (let k = 0; k < params.length; k++) {
        const from = r.argumentOf(c, up, params, k), a = from > 0 ? s.get(from) : null, all = c.vars.get(params[k]) || [];
        if (!a || a.kind !== 'name' || a.name !== stop.name || all.length < 6 || p.raw(all[1]) !== stop.val) continue;
        const e = all.findLast((x, i) => i % 3 === 0), w = s.get(all[all.length - 1]);
        if (!w || p.raw(all[all.length - 2]) === stop.val) continue;
        return better(m, { why: `${c.fn}() only has a copy of ${stop.name}. This line changes its own ${params[k]}, and ${stop.name} stays ${shown(m, stop)}`, ...placeOf(m, w, e) });
      }
    }
  }
  return false;
}

/** int found = 0; … if (x > limit) found++;   The other lines that set it never ran: why? */
function neverSet(m) {
  const { p, s } = m, last = star(m), w = last && last.site ? s.get(last.site) : null, c = last && last.call >= 0 ? p.calls[last.call] : null;
  if (!w || !c || w.kind !== 'name' || !w.set || w.scope !== 'l' || !w.from || s.get(w.from).kind !== 'const' || last.kind === 'setting') return false;
  const all = c.vars.get(w.name) || [];
  if (all.length !== 3) return false;
  const other = s.list.filter(q => q && q.kind === 'name' && q.set && q.name === w.name && q.id !== w.id && s.functionOf(q.id).id === c.site);
  if (!other.length || other.some(q => p.lastAt(q.id, 1e15, last.call, [OP.w]) >= 0)) return false;
  const before = m.stops.length, end = c.end >= 0 ? c.end : p.n;
  m.neverRan(other[0], end, '');
  const why = m.stops.slice(before).find(q => /^this check never/.test(q.why || ''));
  if (why) why.why = `this check was never true, so ${w.name} stays ${shown(m, last)}`;
  if (m.stops.slice(before).some(q => q.made)) for (const q of m.stops.slice(0, before)) q.made = false;
  return m.stops.length > before;
}

/** try { … } catch { return 0; }: the 0 is not wrong by itself. Something went wrong before, and nobody saw it. ways: all lines that the bad value came through */
function swallowed(m, ways) {
  const { p, s } = m, best = star(m);
  if (m.card.status !== 'wrong_output' || (best && best.kind === 'setting')) return null;
  for (const q of ways) {
    const at = q.site ? s.get(q.site) : null, from = at && at.from ? s.get(at.from) : at;
    if (!from || from.kind !== 'const' || !(q.step >= 0)) continue;
    let up = s.get(at.up);
    while (up && !['except', 'function', 'module'].includes(up.kind)) up = s.get(up.up);
    if (!up || up.kind !== 'except') continue;
    const call = p.steps[q.step].call, x = [...p.throws.values()].filter(y => y.caught >= 0 && y.caught <= q.step && p.steps[y.caught].call === call && s.inside(p.steps[y.caught].site, up.id)).pop();
    if (x) return { ...q, kind: 'setting', made: true, why: `the exception ${x.type}${x.text ? ` (${x.text.length > 50 ? x.text.slice(0, 50) + '…' : x.text})` : ''} is caught here, and ${m.d.text(from.value, 0, '', 30)} is used instead` };
  }
  return null;
}

/** The right words are all there, but in another order: who put them in order? */
const wordsOf = t => (t.match(/[\p{L}\p{N}_]+/gu) || []);
const sameWords = m => { const a = wordsOf(m.run.stdout), b = wordsOf(m.run.expected || ''); return a.length > 1 && a.length < 5000 && a.length === b.length && a.join(' ') !== b.join(' ') && [...a].sort().join(' ') === [...b].sort().join(' '); };
function wrongOrder(m) {
  const { p, s, t } = m, end = p.prints.length ? p.prints[p.prints.length - 1] : t.n;
  if (m.card.status !== 'wrong_output' || (star(m) || {}).kind === 'setting' || !sameWords(m)) return false;
  for (let e = end; e >= 0; e--) {
    if (t.op[e] !== OP.c) continue;
    const c = s.get(t.a[e]);
    if (!/^(sort|sorted|toSorted|sort_values|nlargest|nsmallest)$/.test(c.name) || !(p.stepOf[e] >= 0)) continue;
    const f = (p.vias.get(e) || []).map(id => s.get(p.calls[id].site))[0], own = f && s.pathOf(f) && f.line !== c.line ? f : null;
    return better(m, own ? { why: `all words are right, only their order is wrong. ${c.name}() asks this function which one comes first`, ...placeOf(m, own, -1) } : { why: `all words are right, only their order is wrong. ${c.name}() makes the order here`, ...placeOf(m, c, e) });
  }
  return false;
}

/** find("Bob") gave null, and there is a "bob": the check compared two values that are almost the same */
function almost(m) {
  const { p, s, r, d, t } = m, last = star(m);
  if (!last || last.name !== 'return' && last.kind !== 'nothing' || !/^(n|U|F|i-1)$/.test(last.val || 'n') || !(last.call >= 0)) return false;
  const c = p.calls[last.call], plain = v => { const q = v && /^[sSr]/.test(v) ? d.parse(v) : null; return q && q.plain !== undefined ? q.plain : null; };
  for (const q of s.list) {
    if (!q || !(q.kind === 'compare' && /^===?$/.test(q.name) || q.kind === 'call' && q.name === 'equals' && q.method && q.args.length === 1) || s.functionOf(q.id).id !== c.site) continue;
    const sides = q.kind === 'call' ? [q.of, q.args[0][1]] : q.parts;
    for (let e = p.lastAt(q.id, last.event + 1, last.call, [OP.v, OP.a]), k = 0; e >= 0 && k < 2000; e = p.lastAt(q.id, e, last.call, [OP.v, OP.a]), k++) {
      const [a, b] = sides.map(y => plain(r.valueOf(y, e, last.call)));
      if (a === null || b === null || !similar(a, b)) continue;
      for (const y of m.stops) y.made = false;
      m.stops.push({ kind: 'setting', made: false, why: `this check compares ${d.text(r.valueOf(sides[0], e, last.call), e)} with ${d.text(r.valueOf(sides[1], e, last.call), e)}. They are almost the same, but not the same`, ...placeOf(m, q, e) });
      const ways = sides.map(y => (s.get(y).kind === 'const' ? [] : r.ofSite(y, e, last.call))), best = ways.find(w => w.some(y => y.made) && !w.some(y => y.kind === 'taken' || y.kind === 'counts')) || ways.find(w => w.some(y => y.made));       // the value that somebody looked for, not the one of this round
      if (best) m.stops.push(...best); else m.stops[m.stops.length - 1].made = true;
      for (const w of ways) if (w !== best) m.further.unshift(...w);
      return true;
    }
  }
  void t;
  return false;
}

/** "[1, 2, 3, 4]" and not "[1, 2, 3, 4, 5]": every word is right, but the loop that puts them together ended too early (or too late) */
function loopLength(m) {
  const { p, s, t, d } = m, a = wordsOf(m.run.stdout), b = wordsOf(m.run.expected || ''), best = star(m);
  if (m.card.status !== 'wrong_output' || (best && best.kind === 'setting') || !a.length || a.length === b.length || a.length > 5000 || b.length > 5000) return false;
  const [few, many] = a.length < b.length ? [a, b] : [b, a], gap = many.length - few.length;
  if (few.length < 2 || !(few.every((w, i) => w === many[i]) || few.every((w, i) => w === many[i + gap]))) return false;
  const places = [];                                           // the lines that put something into the text or the list
  for (const q of m.stops) {
    const x = q.val ? d.objectOf(q.val) : null;
    if (x && x.sizes) { const z = p.sizeAt(x, p.n); if (z && z.cause >= 0 && z.cause !== x.born) places.push({ site: s.get(t.a[z.cause]), event: z.cause, call: p.callAt(z.cause), name: q.name }); }
    else if (q.site && q.call >= 0 && q.event >= 0) places.push({ site: s.get(q.site), event: q.event, call: q.call, name: q.name });
  }
  for (const q of places) {
    let check = null, loop = null;
    for (let up = s.get((q.site || {}).up); up && !['function', 'module'].includes(up.kind); up = s.get(up.up)) {
      if (up.kind === 'if' && !check) check = up;
      if (up.kind === 'for' || up.kind === 'while') { loop = up; break; }
    }
    const l = loop ? p.loops.findLast(y => y.site === loop.id && y.call === q.call && y.event <= q.event) : null;
    if (!l || l.late || l.rounds.length < 1) continue;
    const from = loop.kind === 'for' && loop.value ? s.get(loop.value) : null, counts = loop.kind === 'while' || (from && from.kind === 'call' && from.name === 'range');
    if (check) return better(m, { why: `this check decides what gets into the result, and the result is too ${a.length < b.length ? 'short' : 'long'}`, ...placeOf(m, check, p.lastAt(check.id, q.event + 1, q.call, [OP.t])) });
    if (!counts) continue;
    return better(m, { why: `this loop ended after ${l.rounds.length} ${l.rounds.length === 1 ? 'round' : 'rounds'}, and the result is too ${a.length < b.length ? 'short' : 'long'}`, step: l.last >= 0 ? l.last : l.rounds[l.rounds.length - 1], file: s.pathOf(loop), line: loop.line });
  }
  return false;
}

function often(m) {
  if (wrongOrder(m) || loopLength(m) || almost(m)) return;
  if (m.card.status === 'wrong_output' && (thrownAway(m) || notKept(m) || onlyCopy(m))) return;
  if (/^(wrong_output|crash)$/.test(m.card.status)) neverSet(m);
}

module.exports = { often, sameWords, swallowed, star, better, placeOf };
