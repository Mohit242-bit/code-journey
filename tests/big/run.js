'use strict';
// A made-up C project with more than 200,000 lines and one planted bug. How long does everything take?
//   node tests/big/run.js [folder]     with a folder: the project stays there
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { follow, openRun } = require('../../engine/session');
const { View } = require('../../engine/view');

const own = process.argv[2], folder = own ? path.resolve(own) : fs.mkdtempSync(path.join(os.tmpdir(), 'cj-big-')), jobs = process.env.JOBS || String(Math.max(1, Math.floor(os.cpus().length / 2)));
process.env.MAKEFLAGS = '-j' + jobs;
if (!own) process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
const ms = t => Math.round(performance.now() - t) + ' ms', say = (what, x) => console.log(`${what.padEnd(46)} ${x}`);

(async () => {
  fs.mkdirSync(folder, { recursive: true });
  execFileSync('python3', [path.join(__dirname, 'gen.py')], { cwd: folder });
  const files = fs.readdirSync(path.join(folder, 'src')).filter(f => f.endsWith('.c'));
  say('lines of C', files.reduce((n, f) => n + fs.readFileSync(path.join(folder, 'src', f), 'utf8').split('\n').length, 0) + ` in ${files.length} files`);
  let t = performance.now(), begin = 0;
  const go = async (what, args) => { t = performance.now(); const r = await follow({ targets: [what], args, cwd: folder, input: '', seconds: 20, deep: false, onState: s => { if (s === 'run') { say('build', ms(t)); begin = performance.now(); } } }); say('run, read and card', ms(begin)); return r; };
  const target = './obj/app';
  const r = await go(target, ['maharashtra99', '1']);
  if (r.card.status === 'build_failed') throw new Error(r.card.why + '\n' + r.output);
  console.log(`  ${r.card.status}: ${r.card.why}\n  stopped ${path.basename(r.card.stopped.file)}:${r.card.stopped.line}, look first at ${path.basename(r.card.born.file)}:${r.card.born.line}  ${r.card.born.text}`);
  const right = path.basename(r.card.born.file) === 'part.c' && /return 0/.test(r.card.born.text);
  say('the right line was found', right ? 'yes' : 'NO');
  fs.appendFileSync(path.join(folder, 'src/finish.c'), '\n');
  await go(target, ['maharashtra99', '1']);
  t = performance.now();
  const v = new View(openRun(r.folder)), info = v.ask('start'); v.ask('step', { n: info.first });
  say(`open the screen (${info.steps} steps)`, ms(t));
  if (!right) process.exitCode = 1;
})().catch(e => { console.error(e.message, e.output || ''); process.exitCode = 1; });
