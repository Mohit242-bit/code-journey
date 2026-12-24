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

const textOf = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
/** Reads a diary. */
function read(folder, language) { const p = new Play(folder); p.language = LANGUAGES[language].words; return p; }

/** Makes the card of a run whose diary is in this folder. */
function cardOf(play, result) { const d = new Data(play, play.lang); return new Maker(play, d, new Trail(play, d), result).make(); }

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
  const seconds = o.seconds || settings.stop_after_seconds || 10, how = lang.start(project, folder, args), common = { cwd: about.cwd, input: o.input, env: { ...(o.steady ? lang.steady : {}), ...project.env, ...how.env } };
  // Does it take long? Then we start the normal program beside it. Only that one can tell "slow" from "never ends".
  let normal = null;
  const touched = () => fs.existsSync(path.join(folder, 'run.touched'));
  const slow = setTimeout(() => {
    if (o.deep === false || o.terminal || o.stream || touched()) return;
    const plain = lang.normal(project, args, folder);
    normal = run({ ...common, env: { ...plain.env }, input: o.input === undefined ? '' : o.input, program: plain.program, args: plain.args, folder: path.join(folder, 'plain'), seconds: seconds - 1.5 }).catch(() => null).finally(() => fs.rmSync(path.join(folder, 'plain'), { recursive: true, force: true }));
  }, 1000);
  const result = await run({ ...common, program: how.program, args: how.args, folder, seconds, terminal: o.terminal, stream: o.stream, events: o.events || 2400000, first: o.first, watch: true, gentle: how.gentle, memory: o.memory, onOutput: o.onOutput, onStart: o.onStart });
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
  const play = read(folder, lang.id);
  let card = cardOf(play, { ...result, expected: o.expected });
  if (play.rec.short) card = { ...card, stopped: null, born: null, bad: [], chain: [], more: [] };
  const plain = await normal;
  if (card.status === 'never_ends' && plain && !plain.timedOut && !plain.waiting) {
    card.status = 'too_slow'; card.bad = []; card.chain = []; card.born = null;
    card.why = `the normal program ends after ${plain.seconds.toFixed(1)} seconds, but recording makes it slower. Give it more time, for example: --seconds ${Math.max(60, 2 * seconds)}`;
  }
  if (result.left.length) card.left = result.left;
  return { card: finish(card), journey: play, result };

  function finish(c) { c.language = lang.id; c.help = explain(c); c.engine = `${lang.name}${project.tool ? ' ' + project.tool.version : ''}, full recording`; return c; }
}

/** The texts of all own files that belong to the run */
const textsOf = play => Object.fromEntries(play.sites.files.filter(Boolean).map(f => [f.path, f.text]));

module.exports = { followTape, read, cardOf, textsOf };
