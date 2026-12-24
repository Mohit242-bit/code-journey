'use strict';
// "Why did this line not run?" Finds the check that said no, or the line where the function left before. The conversation then goes on like every other "why" (why.js).
const { OP, STATEMENTS } = require('./read');

/** @param {import('./why').Why} w  @param {{file: string, line: number, n: number}} o  n: the step that is on the screen. If it is in the same function, we explain this call */
function notRun(w, { file, line, n }) {
  const { p, s, v } = w, missing = { file: v.short(file), line, text: (v.lines(file)[line - 1] || '').trim() };
  const site = statementAt(s, file, line);
  if (!site) return { missing, nothing: true, way: [] };
  if (site.kind === 'function' && !site.up) return { missing, nothing: true, way: [] };
  const home = s.functionOf(site.up || site.id), calls = home ? p.calls.filter(c => c.site === home.id) : [];
  if (!calls.length) return never(w, missing, home);
  const ran = p.steps.flatMap((x, i) => (x.line === site.line && x.file === file && x.how !== 'back' ? [i] : []));
  if (ran.length && !(n >= 0 && p.steps[n].call !== p.steps[ran[ran.length - 1]].call && calls.some(x => x.id === p.steps[n].call) && !ran.some(i => p.steps[i].call === p.steps[n].call))) return { ...w.showStep(ran[ran.length - 1]), ran: ran.length };
  const now = n >= 0 ? p.steps[n].call : -1, c = calls.find(x => x.id === now) || calls[calls.length - 1], end = c.end >= 0 ? c.end : p.n, extra = { missing };
  for (let q = s.get(site.up), under = site; q; under = q, q = s.get(q.up)) {
    if (q.kind === 'function' || q.kind === 'module') return left(w, extra, c, q);
    if (q.kind === 'branch' && q.name === 'case') { const e = p.lastAt(q.id, end + 1, c.id, [OP.t]); if (e >= 0 && p.tape.valueAt(e) === '0') return { ...w.showCheck({ site: { ...q, test: q.test || q.id }, event: e, step: p.stepOf[e] }), ...extra }; if (e >= 0) return left(w, extra, c, q); continue; }
    if ((q.kind === 'if' || q.kind === 'while') && q.test && under.kind === 'branch') {
      const e = p.lastAt(q.id, end + 1, c.id, [OP.t]), no = under.name === 'yes' ? '0' : '1';
      if (e < 0) continue;                                     // the program did not even come to this check: look further out
      const times = count(w, q.id, c, no);
      if (times.no) return { ...w.showCheck({ site: q, event: times.last, step: p.stepOf[times.last] }), ...extra, times: times.no, always: !times.yes };
      return left(w, extra, c, under);
    }
    if (q.kind === 'for') {
      const all = p.loops.filter(l => l.site === q.id && l.call === c.id);
      if (!all.length) continue;
      const empty = all.findLast(l => !l.rounds.length && l.last >= 0);
      if (empty && all.every(l => !l.rounds.length)) return { ...w.showCheck({ site: q, event: p.endOf(empty.last), step: empty.last, loop: true }), ...extra };
      return left(w, extra, c, under.kind === 'branch' ? under : q);
    }
    if ((q.kind === 'branch' && q.name === 'except') || q.kind === 'except') {
      const body = s.get(q.up), t = body && stepsIn(w, c, body);
      if (t && t.length) return { ...w.place(t[t.length - 1]), ...extra, noError: true, used: [], checks: [], skipped: [], things: [], way: [], go: { used: [], checks: [], skipped: [], things: [] } };
    }
  }
  return { missing, nothing: true, way: [] };
}
/** The lines that could run, and did not. Not in this list: comments, empty lines, the second line of a long statement */
function idle(s, file, counts) {
  const out = new Set();
  for (const q of s.list) if (q && ['line', 'if', 'while', 'for'].includes(q.kind) && q.line && !counts.has(q.line) && !out.has(q.line) && s.pathOf(q) === file) out.add(q.line);
  return [...out].sort((a, b) => a - b);
}
/** The smallest statement that stands on this line */
function statementAt(s, file, line) {
  let best = null;
  for (const q of s.list) {
    if (!q || !STATEMENTS.has(q.kind) || q.kind === 'module' || q.kind === 'branch' || !q.line || s.pathOf(q) !== file) continue;
    if (q.line !== line && !(q.kind === 'line' && q.line < line && q.endLine >= line)) continue;
    if (!best || q.line > best.line) best = q;
  }
  return best;
}
const stepsIn = ({ p, s }, c, block) => { const out = []; for (let q = c.first; q >= 0; q = p.next[q]) if (s.inside(p.steps[q].site, block.id)) out.push(q); return out; };
const count = ({ p }, id, c, no) => { let n = 0, yes = 0, last = -1; for (let e = p.lastAt(id, p.n, c.id, [OP.t]), k = 0; e >= 0 && k < 5000; e = p.lastAt(id, e, c.id, [OP.t]), k++) if (p.tape.valueAt(e) === no) { n++; if (last < 0) last = e; } else yes++; return { no: n, yes, last }; };

/** The program was in this block, but left it before it came to the line */
function left(w, extra, c, block) {
  const { p, s } = w, inside = block.kind === 'function' || block.kind === 'module' ? null : stepsIn(w, c, block), n = inside ? inside[inside.length - 1] : c.last;
  if (n === undefined || n < 0) return { ...extra, nothing: true, way: [] };
  let error = null;
  for (const x of p.throws.values()) if (x.step === n || (x.step > n && p.steps[x.step] && p.steps[x.step].call !== c.id && w.callerOf(p.calls[p.steps[x.step].call]) === n)) error = x;
  const q = w.showWay(n, -1, true), site = s.get(p.steps[n].site);
  return { ...q, ...extra, left: true, how: error ? 'error' : site && /^(return|break|continue)$/i.test(site.name) ? site.name.toLowerCase() : site && site.name === 'raise' ? 'error' : c.end < 0 ? 'stopped' : '', error: error ? `${error.type}: ${error.text}` : '' };
}
/** Nobody called this function. Where could it have been called? */
function never(w, missing, home) {
  const { s } = w, fn = home ? home.name : '', places = s.list.filter(q => q && q.kind === 'call' && q.name === fn && s.functionOf(q.id) !== home).slice(0, 8);
  const ran = q => { const st = s.statement(q.id); return w.p.steps.some(x => x.line === (st || q).line && x.file === s.pathOf(q)); };
  return { missing, never: fn, way: [], used: [], checks: [], skipped: [], things: [], places: places.map(q => ({ file: w.v.short(s.pathOf(q)), line: (s.statement(q.id) || q).line, text: s.line(q), ran: ran(q) })), go: { used: [], checks: [], skipped: [], things: [], places: places.map(q => ({ file: s.pathOf(q), line: (s.statement(q.id) || q).line })) } };
}
module.exports = { notRun, idle };
