'use strict';
// Writes a small program in Python, JavaScript or Java, runs it with the recorder and gives back everything that the screen would show.
const { write } = require('./try');
const { follow, openRun } = require('../../engine/session');
const { viewOf } = require('../../engine/view');

/** @param {Record<string, string> | string} files  { 'main.py': text } or only the text of main.py */
async function tell(files, { most = 400, targets, ...options } = {}) {
  const all = typeof files === 'string' ? { 'main.py': files } : files, folder = write(all);
  const r = await follow({ targets: targets || [Object.keys(all)[0]], cwd: folder, seconds: 10, input: '', ...options }), run = openRun(r.folder), v = viewOf(run);
  const start = v.ask('start'), steps = start.steps || 0, step = n => v.ask('step', { n: n < 0 ? steps + n : n }), say = n => step(n).say.map(x => (Array.isArray(x) ? x[1] : x)).join('');
  const lines = Array.from({ length: Math.min(steps, most) }, (_, n) => `${step(n).line}: ${say(n)}`);
  return { folder, r, run, v, card: r.card, start, steps, step, say, lines, all: lines.join('\n'), data: n => step(n).data };
}
module.exports = { tell };
