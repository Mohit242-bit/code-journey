'use strict';
// Mistakes that people make often, in every language. Each rule only looks at what really happened in this run.
// m: the maker of the card. Its stops are the way of the bad value, and the stop with "made" gets the star.
const { OP } = require('./read');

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

function often(m) {
  if (m.card.status === 'wrong_output' && (thrownAway(m) || onlyCopy(m))) return;
  if (/^(wrong_output|crash)$/.test(m.card.status)) neverSet(m);
}

module.exports = { often, swallowed, star, better, placeOf };
