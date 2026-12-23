'use strict';
// Does the heavy work in its own thread, so the editor never has to wait: build, run, read, answer questions.
const { parentPort } = require('worker_threads');
const path = require('path');
const { follow } = require('../engine/session');
const { compare } = require('../engine/compare');
const { detect } = require('../engine/build');
const { Desk, serve } = require('../viewer/server');

const desks = new Map(), waiting = new Map(), pages = new Map();
let stop = null, asked = 0;
const desk = root => { if (!desks.has(root)) desks.set(root, new Desk(root)); return desks.get(root); };
const tell = x => parentPort.postMessage(x);
const ask = x => new Promise(ok => { waiting.set(++asked, ok); tell({ ...x, reply: asked }); });

// The editor becomes slow with very much text. After 1 MB we say so once.
function limited(show) { let n = 0; return (text, isError) => { if (n > 1 << 20) return; n += text.length; show(text, isError); if (n > 1 << 20) show('\n… the program prints more, but it is not shown here.\n', false); }; }

const does = {
  async run({ targets, args, cwd, input, seconds, expected }) {
    const r = await follow({ targets, args, cwd, input: input === undefined ? '' : input, seconds, expected,
      onState: state => tell({ state }), onOutput: limited((text, isError) => tell({ output: text, isError })), onStart: f => { stop = f; }, allow: commands => ask({ allow: commands }) });
    stop = null;
    return { root: r.project.root, run: path.basename(r.folder), status: r.card.status, why: r.card.why || '' };
  },
  async compare(o) {
    const names = { good: 'the input that works', bad: 'the other input', before: 'the older version', now: 'the program', again: 'a second look' };
    const r = await compare({ ...o, input: o.input === undefined ? '' : o.input, onState: (state, what) => tell({ state: state === 'compare' ? 'comparing' : `${{ build: 'building', run: 'running', read: 'reading' }[state] || state} ${names[what] || ''}` }), onStart: f => { stop = f; }, allow: commands => ask({ allow: commands }) });
    stop = null;
    return { root: r.b.about.root, run: r.b.id, differences: r.result.list.length };
  },
  stop() { if (stop) stop(); },
  detect({ targets, cwd }) { const p = detect(targets, cwd); return { kind: p.kind, root: p.root }; },
  ask({ root, run, question, with: what }) { return desk(root).ask({ run, question, with: what }); },
  async page({ root }) { if (!pages.has(root)) pages.set(root, await serve(root)); return pages.get(root).address; },
};

parentPort.on('message', async m => {
  if (m.reply) { const f = waiting.get(m.reply); waiting.delete(m.reply); if (f) f(m.answer); return; }
  try { tell({ id: m.id, answer: await does[m.what](m) }); } catch (e) { stop = null; tell({ id: m.id, error: e.message, details: e.output || '' }); }
});
