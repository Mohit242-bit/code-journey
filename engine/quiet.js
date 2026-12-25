'use strict';
// Some lines run without touching the memory, for example "sleep(1);" or "break;". The recorder does not see them.
// But we know them: the compiler gives us the start of every small block of code, and a block always runs from its first line to its last.
// So if the program came to a later line of a block, then all lines before it ran too. For these lines we add an event of the kind LINE.
const { KIND } = require('./recording');
const { ENTER, LEAVE, BLOCK, ALLOC, FREE, PRINT, PROBLEM, THROW, CAUGHT } = KIND;

/** @param {import('./recording').Recording} r  @param {import('./elf').Elf} elf  @param {import('./dwarf').Dwarf} dwarf
 *  @param {(file: string, line: number) => boolean} wanted   do we want to see this line?
 *  Changes the recording: the new events are put between the others. */
function addQuietLines(r, elf, dwarf, wanted) {
  const blocks = elf.blocks();
  if (!blocks.length) return;
  const starts = Float64Array.from(blocks, b => b.addr), functionOf = new Int32Array(blocks.length);
  for (let k = 0, f = 0; k < blocks.length; k++) { if (blocks[k].first) f = k; functionOf[k] = f; }
  const find = (list, x) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] <= x) lo = m + 1; else hi = m; } return lo - 1; };

  // The lines of one block, in the order in which they run
  const known = new Map(), linesOf = k => {
    let g = known.get(k);
    if (g) return g;
    known.set(k, g = []);
    const unit = dwarf.unitAt(starts[k]), end = k + 1 < starts.length ? starts[k + 1] : Infinity;
    if (!unit) return g;
    const rows = dwarf.rows(unit), die = dwarf.place(starts[k]).die, stop = Math.min(end, die ? die.high : end);
    let q = 0;
    for (let hi = rows.length; q < hi;) { const m = (q + hi) >> 1; if (rows[m][0] < starts[k]) q = m + 1; else hi = m; }
    for (; q < rows.length && rows[q][0] < stop; q++) {
      const [addr, file, line] = rows[q], last = g[g.length - 1];
      if (!line || (last && last.line === line && last.file === file)) continue;
      g.push({ addr, file, line, show: !(die && line === die.line) && wanted(file, line) });
    }
    return g;
  };

  // Every code address: which block, and which line of the block?
  const spots = r.codes.map(code => {
    if (!code) return null;
    const x = code - r.base - 1, k = find(starts, x);
    if (k < 0 || !elf.inside(x)) return null;
    let g = 0;
    const lines = linesOf(k);
    while (g + 1 < lines.length && lines[g + 1].addr <= x) g++;
    return { k, g, f: functionOf[k], first: blocks[k].first };
  });
  const spotAt = new Map(), spotOf = code => { if (!spotAt.has(code)) { const x = code - r.base - 1, k = find(starts, x); let g = 0; const l = k >= 0 ? linesOf(k) : []; while (g + 1 < l.length && l[g + 1].addr <= x) g++; spotAt.set(code, k >= 0 ? { k, g, f: functionOf[k] } : null); } return spotAt.get(code); };

  const before = [], where = [], numbers = new Map(), stacks = [], entry = [];
  const say = (i, line) => {
    if (!line.show) return;
    const code = r.base + line.addr + 1;
    if (!numbers.has(code)) { numbers.set(code, r.codes.length); r.codes.push(code); }
    before.push(i); where.push(numbers.get(code));
  };
  // too: the event itself makes no step (the end of a function), so its own line must be told as well: "return 2;"
  const goTo = (frame, spot, i, too = 0) => { const l = linesOf(spot.k); for (let g = frame.g + 1; g < spot.g + too; g++) say(i, l[g]); frame.g = spot.g; };

  for (let i = 0; i < r.n; i++) {
    const kind = r.kind[i], t = r.thread[i], stack = stacks[t] || (stacks[t] = []);
    if (kind === ALLOC || kind === FREE || kind === PROBLEM || (kind === PRINT && !r.isExact(i))) continue;          // their code address is only the last one that we saw
    if (kind === THROW) { for (const f of stack) f.torn = true; continue; }          // an exception: the rest of the lines did not run
    if (kind === CAUGHT) { while (stack.length > 1 && stack[stack.length - 1].at < r.number(i)) stack.pop(); continue; }
    const spot = spots[r.where[i]];
    if (kind === PRINT) { const f = stack[stack.length - 1]; if (f && spot && f.f === spot.f && f.k === spot.k && !f.torn) { if (spot.g > f.g) goTo(f, spot, i); else f.g = spot.g; } continue; }
    if (kind === ENTER) {
      const up = stack[stack.length - 1], from = r.addr[i] ? spotOf(r.addr[i]) : null;
      if (up && from && from.k === up.k && from.g > up.g) goTo(up, from, i);
      stack.push(entry[t] && spot && entry[t].f === spot.f ? { k: entry[t].k, g: 0, f: spot.f, at: r.number(i) } : { k: spot ? spot.k : -1, g: spot ? spot.g : 0, f: spot ? spot.f : -1, at: r.number(i) });
      entry[t] = null;
      continue;
    }
    if (!spot) { if (kind === LEAVE) stack.pop(); continue; }
    if (kind === BLOCK && spot.first) { entry[t] = spot; continue; }          // this is reported just before the function begins
    let frame = stack[stack.length - 1], broken = false;
    if (!frame || frame.f !== spot.f) {                        // after longjmp: the calls above did not come to their end
      if (stack.some(x => x.f === spot.f)) { while (stack[stack.length - 1].f !== spot.f) stack.pop(); frame = stack[stack.length - 1]; } else stack.push(frame = { k: -1, g: 0, f: spot.f, at: Infinity });
      broken = true;
    }
    if (frame.torn) { frame.torn = false; frame.k = -1; }
    if (frame.k === spot.k) { if (kind === BLOCK) frame.g = spot.g; else if (spot.g > frame.g) goTo(frame, spot, i, kind === LEAVE ? 1 : 0); else frame.g = spot.g; } else {
      if (kind === BLOCK && !broken && frame.k >= 0) { const l = linesOf(frame.k); for (let g = frame.g + 1; g < l.length; g++) say(i, l[g]); }      // the block before is finished
      frame.k = spot.k; frame.g = spot.g;
    }
    if (kind === LEAVE) stack.pop();
  }
  if (before.length) r.insert(before, where, KIND.LINE);
}

module.exports = { addQuietLines };
