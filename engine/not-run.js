'use strict';
// "Why did this line not run?" for C and C++. Finds the check that said no, or the line where the function left before. The conversation then goes on in why.js.
const path = require('path');
const syntax = require('./syntax');
const source = require('./source');
const words = require('./words');
const { inside } = syntax;

const NONE = () => ({ used: [], checks: [], skipped: [], things: [] });
const LEAVES = /\b(return|break|continue|goto|throw|exit|_exit|abort|errx?|longjmp)\b/;

/** All functions of a file: [{ die, file, line, from, to, body }]. line: where its code begins, from..to: its lines */
function functionsOf(j, file) {
  j.byFile = j.byFile || new Map();
  if (j.byFile.has(file)) return j.byFile.get(file);
  const out = [];
  for (const u of j.dwarf.units) {
    if (!u.functions && path.resolve(u.die.dir || '/', u.die.name || '') === file) j.dwarf.load(u);
    for (const die of u.functions || []) {
      const [f, line] = j.firstLine(die);
      if (f !== file || !line || j.isMade(die) || out.some(x => x.line === line)) continue;      // a function of a header is in the program more than once
      const body = syntax.bodyOf(file, line);
      out.push({ die, file, line, from: Math.min(die.line || line, line), to: syntax.lineOf(file, body.end - 1), body });
    }
  }
  j.byFile.set(file, out);
  return out;
}
/** The first letter of a line that belongs to a statement, or -1: empty lines, comments, lonely brackets */
function begin(file, line) {
  const p = syntax.clean(file), at = syntax.position(file, line, 1), m = /^[\s}]*(?:else\b\s*)?(?:do\b\s*)?[\s{]*/.exec(p.text.slice(at, at + source.line(file, line).length)), pos = at + (m ? m[0].length : 0);
  return pos < at + source.line(file, line).length && /[^\s;]/.test(p.text[pos] || ' ') ? pos : -1;
}

/** int one() { return 1; } in one line: its first statement */
const inBody = (f, pos) => (pos <= f.body.from ? f.body.from + /^\s*\{?\s*/.exec(f.body.p.text.slice(f.body.from))[0].length : pos);

/** @param {import('./why').Why} w  @param {{file: string, line: number, n: number}} o  n: the step that is on the screen. If it is in the same function, we explain this call */
function notRun(w, { file, line, n }) {
  const { j, v, story } = w, missing = { file: v.short(file), line, text: source.line(file, line).trim() }, nothing = { missing, nothing: true, way: [] };
  const first = begin(file, line), home = functionsOf(j, file).filter(f => line >= f.from && line <= f.to).sort((a, b) => b.from - a.from)[0];
  const start = home && first >= 0 ? inBody(home, first) : first;
  if (first < 0 || !home || start >= home.body.end - 1 || syntax.lineOf(file, start) !== line) return nothing;
  const q = syntax.pieceAt(home.body, start), pos = q.head ? q.head.head[0] : q.from, from = syntax.lineOf(file, pos), to = syntax.lineOf(file, Math.max(q.from, (q.head ? q.head.head[1] : q.end) - 1)), here = q.head ? q.head.head : [q.from, q.end];
  const calls = j.calls.filter(c => c.die && (c.die === home.die || (c.file === file && c.line === home.line)));
  if (!calls.length) return never(w, missing, home);
  const ran = [];
  for (let l = from; l <= to; l++) for (const i of w.stepsOn(file, l)) if (inside(here, story.positionOf(i))) ran.push(i);
  ran.sort((a, b) => a - b);
  const now = n >= 0 ? j.steps[n].call : -1, mine = calls.find(c => c.id === now), c = mine || calls[calls.length - 1], extra = { missing };
  if (ran.length && !(mine && !ran.some(i => j.steps[i].call === now))) { const times = ran.filter((i, k) => !(j.steps[i].back >= 0 && ran[k - 1] >= 0 && j.steps[ran[k - 1]].call === j.steps[i].call)).length; return { ...w.stopped(ran[ran.length - 1]), stopped: '', ran: Math.max(1, times) }; }
  const caught = catchAround(home.body, pos);
  if (caught && !j.throws.some(x => x.caught === c.id)) { const l = stepsIn(w, c, caught); return l < 0 ? nothing : { ...w.place(w.at(l)), ...extra, noError: true, way: [], ...NONE(), go: NONE() }; }
  const end = j.callEnd(c.id) + 1;
  for (const s of syntax.around(home.body, pos)) {
    const head = w.headStep(c.id, s, c.last);
    if (head < 0) continue;                                    // the program did not even come to this check: look further out
    if (!w.asks(s)) {
      if (stepsIn(w, c, s.body) >= 0) return left(w, extra, c, s.body);
      const text = syntax.textOf(s, s.each ? s.cond : s.head), h = w.at(head);
      return { ...w.place({ ...h, pos: s.head[0] + 1 }), ...extra, check: { line: syntax.lineOf(file, s.head[0]), file: v.short(file), text, filled: '', yes: false, loop: true, rounds: 0 }, way: [], ...NONE(), used: w.boxes(h).map(u => w.words(u)), go: { ...NONE(), used: w.boxes(h) } };
    }
    const all = w.visits(c.id, file, s, c.at - 1, end, 5000), want = inside(s.body, pos), label = s.kind === 'switch' ? w.labelAbove(s, pos) : undefined;
    const fits = x => (label === undefined ? x.ok === want : (story.labelOf({ s, to: x.to }) || '').replace(/^case\s*/, '').trim() === label), yes = all.filter(fits), no = all.filter(x => !fits(x));
    if (no.length && !(yes.length && s.kind !== 'if')) return { ...w.showCheck(w.check(c.id, s, no[0].step, label === undefined ? no[0].ok : false, label === undefined ? {} : { label })), ...extra, times: no.length, always: !yes.length };
    if (all.length) return left(w, extra, c, want ? s.body : s.other);
  }
  return left(w, extra, c, null);
}
/** The last step of this call in a piece of the text, or -1 */
function stepsIn(w, c, range) { for (let q = c.last, k = 0; q >= 0 && k < 1e6; q = w.story.prev[q], k++) if (inside(range, w.story.positionOf(q))) return q; return -1; }
/** catch (…) { here } -> the try block that belongs to it */
function catchAround(body, pos) {
  const t = body.p.text;
  for (const m of t.slice(body.from, body.end).matchAll(/\btry\s*(?=\{)/g)) {
    const from = body.from + m.index + m[0].length;
    let end = syntax.skip(t, from);
    for (let c; (c = /^\s*catch\s*\([^)]*\)\s*(?=\{)/.exec(t.slice(end, end + 400))); ) { const open = end + c[0].length, stop = syntax.skip(t, open); if (pos >= open && pos < stop) return [from, syntax.skip(t, from)]; end = stop; }
  }
  return null;
}
/** The program was in this block, but left it before it came to the line */
function left(w, extra, c, range) {
  const { j } = w, n = range ? stepsIn(w, c, range) : c.last;
  if (n < 0) return { ...extra, nothing: true, way: [] };
  const x = j.throws.findLast(y => y.step === n || (c.left && y.event > j.steps[n].event)), error = x ? words.thrown(x) : null, text = w.story.text(n), m = LEAVES.exec(text);
  return { ...w.showWay(n, -1, true), ...extra, left: true, how: error ? 'error' : m ? m[1] : c.end < 0 || c.left ? 'stopped' : '', error: error ? `${error.type}${error.text ? ': ' + error.text : ''}` : '' };
}
/** Nobody called this function. Where could it have been called? */
function never(w, missing, home) {
  const { j, v } = w, name = home.die.short || home.die.name, found = [], files = new Set([...j.files]);
  for (const u of j.dwarf.units) { const f = path.resolve(u.die.dir || '/', u.die.name || ''); if (j.isOwn(f)) files.add(f); }
  for (const file of files) {
    const { text } = syntax.clean(file), near = new RegExp(`(?<![\\w~])${name.replace(/[^\w]/g, '\\$&')}\\s*\\(`, 'g');
    if (found.length >= 8 || !text.includes(name)) continue;
    for (const m of text.matchAll(near)) {
      const f = functionsOf(j, file).find(x => m.index > x.body.from && m.index < x.body.end), line = syntax.lineOf(file, m.index);
      if (f && !(f.die === home.die) && found.length < 8 && !found.some(x => x.file === file && x.line === line)) found.push({ file, line, ran: w.stepsOn(file, line).length > 0 });
    }
  }
  return { missing, never: home.die.name, way: [], ...NONE(), places: found.map(x => ({ file: v.short(x.file), line: x.line, text: source.line(x.file, x.line).trim(), ran: x.ran })), go: { ...NONE(), places: found.map(x => ({ file: x.file, line: x.line })) } };
}
/** The lines that could run, and did not. Not in this list: comments, empty lines, the second line of a long statement */
function idle(j, file, counts) {
  const out = [];
  for (const f of functionsOf(j, file)) {
    const rows = new Set(j.dwarf.rows(f.die.unit).filter(r => r[1] === file && r[0] >= f.die.low && r[0] < f.die.high).map(r => r[2]));
    for (const line of rows) {
      const at = line && !counts.has(line) ? begin(file, line) : -1, pos = at < 0 ? -1 : inBody(f, at);
      if (pos <= f.body.from || pos >= f.body.end - 1 || syntax.lineOf(file, pos) !== line) continue;
      const q = syntax.pieceAt(f.body, pos), a = syntax.lineOf(file, q.head ? q.head.head[0] : q.from), b = syntax.lineOf(file, Math.max(q.from, (q.head ? q.head.head[1] : q.end) - 1));
      let ran = a !== line;
      for (let l = a; l <= b && !ran; l++) ran = counts.has(l);
      if (!ran) out.push(line);
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}
module.exports = { notRun, idle, functionsOf };
