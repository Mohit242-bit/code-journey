'use strict';
// Makes the demo page docs/demo: seven small runs in four languages were recorded, and every answer that the screen can ask for is in one file.
// So the page works on any web server, without the tool.     node docs/make-demo.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { follow, openRun } = require('../engine/session');
const { compare } = require('../engine/compare');
const { viewOf } = require('../engine/view');

const out = path.join(__dirname, 'demo'), viewer = path.join(__dirname, '../viewer'), work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-demo-')), cwd = path.join(work, 'shop');
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));

function answers(folder) {
  const v = viewOf(openRun(folder)), j = v.j || v.p, all = {}, texts = new Map(), list = [];
  const put = (question, what, x) => { const t = JSON.stringify(x); if (!texts.has(t)) { texts.set(t, list.length); list.push(t); } all[question + JSON.stringify(what)] = texts.get(t); };
  const start = { ...v.ask('start'), folder: '' }, n = start.steps, seen = new Set();
  put('start', {}, start); put('time', {}, v.ask('time', { width: 2000 }));
  for (const f of start.files) put('file', { name: f.name }, v.ask('file', { name: f.name }));
  put('kids', { id: -1 }, v.ask('kids', { id: -1 }));
  for (const c of j.calls) { put('kids', { id: c.id }, v.ask('kids', { id: c.id })); put('label', { id: c.id }, v.ask('labels', { ids: [c.id] })[0]); }
  for (const l of j.loops) for (let from = 0; from <= (v.j ? v.story.count(l) : l.rounds.length); from += 40) put('rounds', { id: l.id, from }, v.ask('rounds', { id: l.id, from, count: 40 }));
  for (let k = 0; k < n; k++) {
    const s = v.ask('step', { n: k });
    put('step', { n: k }, s);
    const look = x => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(look); if (x.addr && x.size) { const id = `${k}:${x.addr}:${x.size}`; if (!seen.has(id)) { seen.add(id); for (const q of ['who', 'history']) try { put(q, { addr: x.addr, size: x.size, n: k }, v.ask(q, { addr: x.addr, size: x.size, n: k })); } catch { /* the screen does not ask this */ } } } Object.values(x).forEach(look); };
    look(s.data);
  }
  // "Find it together" (from the stop on) and "Is something missing at the end?": the questions, five answers deep
  for (const from of start.why ? [...(start.stop >= 0 ? [{}] : []), { end: true }] : []) for (let todo = [[]], asked = 0; todo.length && asked < 400; asked++) {
    const answers = todo.shift(), q = v.ask('why', { ...from, answers });
    put('why', { ...from, answers }, q);
    if (!q.done && !q.lost && answers.length < 5) for (const g of q.groups) for (const x of g.list) todo.push([...answers, x.answer]);
  }
  return { all, list, steps: j.steps.map(s => [v.short(s.file), s.line]) };
}

(async () => {
  fs.cpSync(path.join(__dirname, 'examples'), cwd, { recursive: true });
  const crash = await follow({ targets: ['bill.c'], args: ['milk', 'butter'], cwd, input: '' }), sort = await follow({ targets: ['sort.c'], cwd, input: '' }), tree = await follow({ targets: ['tree.c'], cwd, input: '' });
  const [python, script, java] = await Promise.all([follow({ targets: ['school.py'], cwd, input: '' }), follow({ targets: ['basket.js'], cwd, input: '', expected: '6' }), follow({ targets: ['Phones.java'], cwd, input: '' })]);
  const both = await compare({ mode: 'inputs', targets: ['bill.c'], cwd, good: ['bread'], bad: ['butter'] });
  const show = [[crash.folder, 'C: a crash'], [python.folder, 'Python: a crash'], [script.folder, 'JavaScript: a wrong result'], [java.folder, 'Java: a crash'], [sort.folder, 'C: sorting, no error'], [tree.folder, 'C: a tree'], [both.b.folder, 'C: compare two inputs']], data = {};
  for (const f of [...show.map(x => x[0]), both.a.folder]) data[path.basename(f)] = answers(f);
  const about = f => { const r = JSON.parse(fs.readFileSync(path.join(f, 'run.json'), 'utf8')), c = JSON.parse(fs.readFileSync(path.join(f, 'card.json'), 'utf8')); return { id: path.basename(f), name: r.name, args: r.args, date: r.date, status: c.status, why: c.why || '' }; };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'data.js'), `window.DEMO_DATA = ${JSON.stringify({ runs: show.map(([f, title]) => ({ ...about(f), title })), data }).replace(/</g, '\\u003c')};\n`);
  for (const f of ['style.css', 'dom.js', 'draw.js', 'app.js']) fs.copyFileSync(path.join(viewer, f), path.join(out, f));
  fs.writeFileSync(path.join(out, 'index.html'), fs.readFileSync(path.join(viewer, 'index.html'), 'utf8')
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src data:">')
    .replace('<html lang="en">', '<html lang="en" class="demo">').replace('<title>Code Journey</title>', '<title>Code Journey, demo</title>').replace('<header>', '<nav id="demo" class="demobar"></nav>\n<header>').replace('<script src="dom.js">', '<script src="data.js"></script>\n<script src="demo.js"></script>\n<script src="dom.js">'));
  const size = fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
  console.log(`docs/demo: ${show.length} programs, ${Math.round(size / 1024)} KB`);
})().catch(e => { console.error(e); process.exitCode = 1; });
