'use strict';
// Unusual but healthy programs in Python (and later others). Each one must print the same as without us, get no false alarm, and every question of the screen must have an answer.
//   node tests/odd-tape.js            all
//   node tests/odd-tape.js errors     only this one, with details
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const { detect } = require('../engine/build');
const { followTape } = require('../engine/tape/session');
const { TapeView } = require('../engine/tape/view');
const { inParallel } = require('./bugs');
const { LANGUAGES } = require('../engine/tape/languages');

const home = path.join(__dirname, 'odd'), HOMES = { python: /\.py$/, javascript: /\.(js|mjs)$/, java: /\.java$/ };
const INPUT = '2\n3 4\n5 6\nthe rest\n', ARGS = ['one', 'two words'];

const plain = (cmd, args, cwd, env) => new Promise(ok => { const c = spawn(cmd, args, { cwd, env: { ...process.env, ...env } }), out = []; c.stdout.on('data', d => out.push(d)); c.stderr.on('data', () => {}); c.stdin.end(INPUT); c.on('close', code => ok({ code, out: Buffer.concat(out).toString() })); });

/** Asks every question about (almost) every step. Returns what went wrong. */
function askAll(view, most = 400) {
  const strange = view.run.about.language === 'javascript' ? /\[object (?!Object\]|global)/ : /undefined|\[object/;       // in JavaScript undefined is a normal value
  const bad = [], info = view.ask('start'), n = info.steps, every = Math.max(1, Math.floor(n / most)), sentences = [];
  const seen = v => { const t = JSON.stringify(v); if (view.run.about.language !== 'javascript' && /undefined|\[object|NaN(?!")|�/.test(t.replace(/"text":"(?:[^"\\]|\\.)*"/g, ''))) bad.push('strange text: ' + t.slice(0, 200)); return v; };
  try {
    for (let i = 0; i < n; i++) view.story.check(i);          // cheap: so really every step. A rare line must not need luck to be tested
    for (let i = 0; i < n; i += every) {
      const s = view.ask('step', { n: i });
      JSON.stringify(s);
      const say = s.say.map(p => (Array.isArray(p) ? p[1] : p)).join('');
      sentences.push(say);
      if (!say.trim() || strange.test(say)) bad.push(`step ${i}: "${say}"`);
      if (i % (every * 7) === 0) for (const f of s.data.frames) for (const r of [...f.rows, ...f.arrays.flatMap(a => a.cells)].slice(0, 6)) { seen(view.ask('who', { addr: r.addr, size: 1, n: i })); view.ask('history', { addr: r.addr, size: 1, n: i }); }
    }
    for (let id = 0; id < Math.min(60, info.loops); id++) JSON.stringify(view.ask('rounds', { id }));
    if (n) { const roots = view.ask('kids', {}); seen(view.ask('labels', { ids: roots.flatMap(g => g.ids).slice(0, 100) })); view.ask('labels', { ids: Array.from({ length: 200 }, (_, i) => i) }); view.ask('time', { width: 300 }); view.ask('find', { text: '1' }); for (const f of info.files) view.ask('file', { name: f.name }); }
  } catch (e) { bad.push(e.stack.split('\n').slice(0, 3).join(' ')); }
  return { bad, sentences };
}

async function one(language, name, work) {
  const from = path.join(home, language), folder = path.join(work, language + '-' + name.replace(/\W/g, '_'));
  fs.cpSync(from, folder, { recursive: true });
  const file = path.join(folder, name), project = detect([file], folder), about = { args: ARGS, cwd: folder, root: folder };
  fs.mkdirSync(path.join(folder, '.run'));
  const lang = LANGUAGES[language], r = await followTape({ input: INPUT, seconds: 20 }, project, about, path.join(folder, '.run')), how = lang.normal(project, ARGS, path.join(folder, '.run')), real = await plain(how.program, how.args, folder, how.env), problems = [];
  if (r.result && r.result.stdout !== real.out) problems.push(`other output:\n--- normal\n${real.out}\n--- with recorder\n${r.result.stdout}\n${r.result.stderr.slice(-1500)}`);
  if (r.result && r.result.code !== real.code) problems.push(`ends with ${r.result.code}, not ${real.code}: ${r.result.stderr.slice(-1500)}`);
  if (!r.card) return { name, problems: [...problems, 'no card'] };
  if (r.card.status !== 'ok') problems.push(`false alarm: ${r.card.status}: ${r.card.why}`);
  let steps = 0, all = { bad: [], sentences: [] };
  if (r.journey) { all = askAll(new TapeView({ about, card: r.card, journey: r.journey, stdout: r.result.stdout, folder: path.join(folder, '.run'), sources: {} })); problems.push(...all.bad.slice(0, 5)); steps = r.journey.steps.length; }
  return { name, problems, steps, sentences: all.sentences };
}

async function odd({ only = [], jobs = Number(process.env.JOBS) || Math.max(1, os.cpus().length >> 2) } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-odd-')), list = [];
  for (const [language, pattern] of Object.entries(HOMES)) if (LANGUAGES[language] && LANGUAGES[language].find(process.cwd()) && fs.existsSync(path.join(home, language))) for (const f of fs.readdirSync(path.join(home, language)).sort()) if (pattern.test(f) && (!only.length || only.includes(f.replace(pattern, '')) || only.includes(language))) list.push([language, f]);
  try { return await inParallel(list, jobs, ([language, f]) => one(language, f, work).catch(e => ({ name: f, problems: [e.stack] }))); } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
module.exports = { odd, askAll };
void spawnSync;

if (require.main === module) {
  const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
  odd({ only }).then(list => {
    for (const x of list) { console.log(`${x.problems.length ? '✗' : '✓'} ${x.name.padEnd(24)} ${x.steps ?? ''} steps`); for (const p of x.problems) console.log('    ' + p.replace(/\n/g, '\n    ').slice(0, 3000)); if (process.argv.includes('--say')) console.log((x.sentences || []).join('\n')); }
    const bad = list.filter(x => x.problems.length).length;
    console.log(`${list.length - bad} of ${list.length} as expected`);
    process.exitCode = bad ? 1 : 0;
  });
}
