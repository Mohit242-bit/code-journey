'use strict';
// Looks for contradictions in one recording. Gives back a list of texts: empty means that everything fits together.
const path = require('path');
const { Memory } = require('../../engine/memory');
const { KIND } = require('../../engine/recording');
const { View } = require('../../engine/view');

/** 1. Every value that the engine calculated must be the value that the program really read. */
function values(j) {
  const r = j.rec, wrong = new Map(), s = { memory: new Memory(r.low, r.high), from: [], loose: [] };
  if (r.lost) return [];
  const notebook = j.elf.objectAt('__ubsan_vptr_type_cache'), cache = notebook ? r.base + notebook : -2000;
  for (let i = 0; i < r.n; i++) {
    if (r.kind[i] === KIND.LOAD && r.addr[i] >= cache && r.addr[i] < cache + 1024) continue;
    if (r.kind[i] === KIND.LOAD) {
      const size = Math.min(8, r.size[i]), a = r.addr[i], known = s.memory.read(a, size), real = Buffer.alloc(8);
      real.writeUInt32LE(r.lo[i], 0); real.writeUInt32LE(r.hi[i], 4);
      // A change that we did not see is no contradiction, if the engine says so itself.
      if (known && !known.equals(real.subarray(0, size)) && !(j.unseen.get(a) || []).includes(i)) { const p = j.at(i); wrong.set(`${path.basename(p.file)}:${p.line} ${j.nameOf(i)}: calculated ${known.toString('hex')}, read ${real.subarray(0, size).toString('hex')}`, 1); }
    }
    j.apply(s, i);
  }
  return [...wrong.keys()].slice(0, 5);
}

/** 2. Every question of the screen must have an answer without a crash, and without "undefined" in it. */
function questions(run, most = 40) {
  const bad = [], v = new View(run), j = run.journey, n = j.steps.length;
  const ask = (q, w) => { try { const x = v.ask(q, w); JSON.stringify(x); return x; } catch (e) { bad.push(`${q} ${JSON.stringify(w)}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); return null; } };
  ask('start'); ask('time'); ask('kids', { id: -1 });
  for (const c of j.calls.slice(0, most)) { ask('kids', { id: c.id }); ask('labels', { ids: [c.id] }); }
  for (const l of j.loops.slice(0, most)) ask('rounds', { id: l.id });
  for (const text of ['1', 'a', 'NULL', '3.5', "'x'", '(', '\\']) ask('find', { text });
  for (let k = 0; k < n && bad.length < 5; k += Math.max(1, Math.floor(n / most))) {
    const s = ask('step', { n: k });
    if (!s) continue;
    const text = s.say.map(p => (typeof p === 'string' ? p : p[1])).join('');
    if (/undefined|\[object|\bNaN\b/.test(text + JSON.stringify(s.notes))) bad.push('strange sentence: ' + text);
    for (const f of s.data.frames) for (const x of f.rows.slice(0, 5)) { ask('who', { addr: x.addr, size: x.size, n: k }); ask('history', { addr: x.addr, size: x.size, n: k }); }
  }
  return bad;
}
/** 3. Values in our own lines that were changed by code that the recorder cannot see. This is allowed, but in a small program it often shows a hole in the recorder. */
function riddles(j) {
  const out = new Set();
  for (const l of j.unseen.values()) for (const i of l) { const p = j.at(i); if (p.own) out.add(`${p.line} ${j.nameOf(i)}`); }
  return [...out].slice(0, 6);
}
module.exports = { values, questions, riddles };
