'use strict';
// One complete run of a program in a language with objects: start it with the recorder, read the diary, make the card, save everything.
const fs = require('fs');
const path = require('path');
const { run } = require('../run');
const { ownFolder, BuildError } = require('../build');
const { useNames } = require('../secrets');
const { explain } = require('./advice');
const { Play } = require('./play');
const { Data } = require('./data');
const { Trail } = require('./trail');
const { Maker, syntaxCard } = require('./card');
const { LANGUAGES } = require('./languages');

const { unsure, aboutTests } = require('../ends');
const textOf = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
/** Reads a diary. */
function read(folder, language) { const p = new Play(folder); p.language = LANGUAGES[language].words; return p; }

/** Makes the card of a run whose diary is in this folder. */
function cardOf(play, result) { const d = new Data(play, play.lang); return new Maker(play, d, new Trail(play, d), result).make(); }

/** The tests at normal speed: { green: how many, red: [names], broken: a file could not be loaded, over: did all of them run }. Nothing is recorded */
async function redTests(project, args, { cwd, input, env, seconds, onStart, folder, state }) {
  const lang = LANGUAGES[project.language], file = path.join(folder, 'look.json'), q = lang.look(project, args, file);
  state('tests');
  const r = await run({ cwd, onStart, env: { ...env, ...q.env }, input: input === undefined ? '' : input, program: q.program, args: q.args, folder: path.join(folder, 'plain'), seconds: Math.max(120, seconds) }).catch(() => null);
  fs.rmSync(path.join(folder, 'plain'), { recursive: true, force: true });
  try { return { ...JSON.parse(textOf(file)), seconds: r ? r.seconds : 0 }; } catch { return { green: 0, red: [], over: false, seconds: 0 }; }
}

/** @param {object} o  the same options as for follow() in engine/session.js  @param {any} project  @param {any} about  @param {string} folder  a new folder for this run */
async function followTape(o, project, about, folder) {
  const lang = LANGUAGES[project.language], state = o.onState || (() => {}), args = about.args, settings = project.settings || {};
  about.language = lang.id;
  if (lang.prepare) {                                          // a language that has to be compiled first
    state('build');
    const bad = await lang.prepare(project, ownFolder(project.home || project.root));
    if (bad && bad.noMain) throw new BuildError(bad.noMain);
    if (bad) return { card: finish(syntaxCard(bad.file, bad.line, lang.words.syntax(bad.message, bad.code, bad.text, textOf(bad.file)), bad.text)), journey: null, output: bad.output, result: { stdout: '', stderr: bad.output, code: 1, signal: 0, left: [] } };
  }
  state('run');
  const seconds = o.seconds || settings.stop_after_seconds || 10, how = lang.start(project, folder, args), common = { cwd: about.cwd, input: o.input, env: { ...(o.steady ? lang.steady : {}), ...(o.shake ? { CJ_SHAKE: String(o.shake) } : {}), ...project.env, ...how.env } };
  // Does it take long? Then we start the normal program beside it. Only that one can tell "slow" from "never ends".
  let normal = null, tests = null;
  if (project.tests && lang.look && (o.only || o.deep !== false)) { tests = o.only ? { red: [o.only] } : await redTests(project, args, { ...common, seconds, onStart: o.onStart, folder, state }); if (tests.red.length && !tests.broken) fs.writeFileSync(path.join(folder, 'run.only'), tests.red[0], { mode: 0o600 }); }
  const touched = () => fs.existsSync(path.join(folder, 'run.touched')), typed = () => !!(o.terminal || o.stream) && fs.existsSync(path.join(folder, 'run.reads'));       // a person typed something: we cannot do that a second time
  const slow = setTimeout(() => {
    if (o.deep === false || typed() || tests || touched()) return;
    const plain = lang.normal(project, args, folder);
    normal = run({ ...common, env: { ...plain.env }, input: o.input === undefined ? '' : o.input, program: plain.program, args: plain.args, folder: path.join(folder, 'plain'), seconds: seconds - 1.5 }).catch(() => null).finally(() => fs.rmSync(path.join(folder, 'plain'), { recursive: true, force: true }));
  }, 1000);
  const go = () => run({ ...common, program: how.program, args: how.args, folder, seconds, terminal: o.terminal, stream: o.stream, events: o.events || 2400000, first: o.first, watch: true, gentle: how.gentle, memory: o.memory, onOutput: o.onOutput, onStart: o.onStart });
  let result = await go();
  clearTimeout(slow);
  try { result.locks = JSON.parse(fs.readFileSync(path.join(folder, 'run.locks'), 'utf8')); } catch { /* no threads that block each other */ }
  try { result.alive = JSON.parse(fs.readFileSync(path.join(folder, 'run.alive'), 'utf8')); } catch { /* it was not stopped, or it could not say it */ }
  about.seconds = result.seconds; about.first = !!o.first;
  if (result.input !== undefined) fs.writeFileSync(path.join(folder, 'input.txt'), result.input, { mode: 0o600 });
  fs.writeFileSync(path.join(folder, 'out.txt'), result.stdout, { mode: 0o600 });
  fs.writeFileSync(path.join(folder, 'err.txt'), result.stderr, { mode: 0o600 });

  state('read');
  useNames(settings.hide);
  const wrong = path.join(folder, 'run.syntax');
  if (fs.existsSync(wrong)) { const [file, line, message, text] = JSON.parse(fs.readFileSync(wrong, 'utf8')); return { card: finish(syntaxCard(file, line, lang.words.syntax ? lang.words.syntax(message) : message, text)), journey: null, output: '', result }; }
  if (!fs.existsSync(path.join(folder, 'run.tape')) || !fs.statSync(path.join(folder, 'run.tape')).size) return { card: null, journey: null, result };
  let play = read(folder, lang.id);
  // Red together with the others, but green alone? Then we have to follow all of them
  if (tests && fs.existsSync(path.join(folder, 'run.only')) && !play.red && !result.timedOut && !o.only) {
    for (const f of fs.readdirSync(folder)) if (f.startsWith('run.')) fs.unlinkSync(path.join(folder, f));
    state('run'); result = await go(); about.seconds = result.seconds; state('read');
    play = read(folder, lang.id); tests.alone = play.red ? 'green' : 'changes';
  }
  let card = cardOf(play, { ...result, expected: o.expected });
  if (play.rec.short) card = { ...card, stopped: null, born: null, bad: [], chain: [], more: [] };
  const plain = tests && tests.over && !tests.red.length ? tests : typed() ? null : await normal, long = card.status === 'never_ends';
  if (tests && !o.only) { card.tests = { green: tests.green, red: tests.red, alone: tests.alone || '', all: !!tests.over }; aboutTests(card); }
  if (long && o.deep !== false && !plain) unsure(card, seconds, result, touched());
  if (long && plain && !plain.timedOut && !plain.waiting) {
    card.status = 'too_slow'; card.bad = []; card.chain = []; card.born = null;
    card.why = tests ? `all ${tests.green} tests are green, in ${tests.seconds.toFixed(1)} seconds. But following every step of all of them takes longer than ${seconds} seconds. Choose one test${/pytest/.test(about.targets.join(' ')) ? ', for example with -k and a part of its name' : ''}, or give it more time: --seconds ${Math.max(60, 2 * seconds)}`
      : `the normal program ends after ${plain.seconds.toFixed(1)} seconds, but recording makes it slower. Give it more time, for example: --seconds ${Math.max(60, 2 * seconds)}`;
  }
  if (result.left.length) card.left = result.left;
  return { card: finish(card), journey: play, result };

  function finish(c) { c.language = lang.id; c.help = explain(c); c.engine = `${lang.name}${project.tool ? ' ' + project.tool.version : ''}, full recording`; return c; }
}

/** The texts of all own files that belong to the run */
const textsOf = play => Object.fromEntries(play.sites.files.filter(Boolean).map(f => [f.path, f.text]));

module.exports = { followTape, redTests, read, cardOf, textsOf };
