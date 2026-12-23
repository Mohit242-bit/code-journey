'use strict';
// Which line of the old text is which line of the new text? (The method of Myers, the same as in "diff".)
const MOST_CHANGES = 1500;

/** @param {string[]} old  @param {string[]} now
 *  @returns {{to: Int32Array, changed: Set<number>}}  to[line of the old text] = line of the new text, or 0: this line is gone.  changed: new lines that are new or different */
function matchLines(old, now) {
  const a = old.map(t => t.trim()), b = now.map(t => t.trim()), to = new Int32Array(a.length + 1), changed = new Set();
  let from = 0, ea = a.length, eb = b.length;
  while (from < ea && from < eb && a[from] === b[from]) { to[from + 1] = from + 1; from++; }
  while (ea > from && eb > from && a[ea - 1] === b[eb - 1]) { to[ea] = eb; ea--; eb--; }
  for (const [i, j] of same(a.slice(from, ea), b.slice(from, eb))) to[from + i + 1] = from + j + 1;
  // Between two equal parts: a line that is only a little different is still "the same line, changed".
  for (let i = 1, j = 1; i <= a.length || j <= b.length;) {
    if (i <= a.length && to[i] === j) { i++; j++; continue; }
    let i2 = i, j2;
    while (i2 <= a.length && !to[i2]) i2++;
    j2 = i2 <= a.length ? to[i2] : b.length + 1;
    for (let q = j; q < j2; q++) changed.add(q);
    for (let p = i, q = j; p < i2; p++) for (let k = q; k < j2; k++) if (alike(a[p - 1], b[k - 1])) { to[p] = k; q = k + 1; break; }
    i = i2; j = j2;
  }
  return { to, changed };
}

const words = t => t.match(/\w+|[^\s\w]/g) || [];
function alike(x, y) {
  const names = t => t.match(/\w+/g) || [];
  return share(names(x), names(y)) >= 0.5 && share(words(x), words(y)) >= 0.6;
}
function share(a, b) {                                         // how much do two lists have in common? 0 = nothing, 1 = everything
  const left = new Map();
  let both = 0;
  for (const w of a) left.set(w, (left.get(w) || 0) + 1);
  for (const w of b) { const n = left.get(w); if (n) { both++; left.set(w, n - 1); } }
  return a.length && b.length ? 2 * both / (a.length + b.length) : 0;
}

function same(a, b) {
  const n = a.length, m = b.length, most = Math.min(n + m, MOST_CHANGES), saved = [];
  if (!n || !m) return [];
  let v = new Int32Array(2 * most + 3);
  for (let d = 0; d <= most; d++) {
    saved.push(v.slice(most + 1 - d - 1, most + 1 + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[most + k] < v[most + k + 2]) ? v[most + k + 2] : v[most + k] + 1, y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[most + 1 + k] = x;
      if (x >= n && y >= m) return back(saved, d, k, n, m);
    }
  }
  return [];                                                   // two completely different texts
}
function back(saved, d, k, x, y) {
  const out = [];
  for (; d >= 0; d--) {
    const v = saved[d], at = q => v[d + 1 + q], down = k === -d || (k !== d && at(k - 1) < at(k + 1)), before = down ? k + 1 : k - 1, x0 = d ? at(before) : 0, y0 = d ? x0 - before : 0;
    while (x > x0 && y > y0 && x > 0 && y > 0 && x - 1 >= (d ? (down ? x0 : x0 + 1) : 0)) { out.push([x - 1, y - 1]); x--; y--; }
    x = x0; y = y0; k = before;
  }
  return out.reverse();
}
module.exports = { matchLines };
