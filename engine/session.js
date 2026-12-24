'use strict';
// One complete run from the outside: build, run once, read, make the card, save everything in .journey/runs/<time>.
// The terminal command, the browser page and the VS Code extension all start here.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { detect, build, findClang, plusOf, ownFolder, BuildError, inside, SOURCE, PLUS } = require('./build');
const { run } = require('./run');
const { Journey } = require('./journey');
const { makeCard } = require('./card');
const { quickLook } = require('./recording');
const { unsure } = require('./ends');
const { secondCheck } = require('./second-check');
const source = require('./source');
const words = require('./words');
const { useNames } = require('./secrets');
const { LANGUAGES } = require('./tape/languages');
const { explain, warnings, WARN } = require('./advice');

const KEEP_RUNS = 10, KEEP_DAYS = 7, KEEP_BYTES = 2 ** 30;

/**
 * @param {object} o
 * @param {string[]} o.targets     "./bill" or .c files
 * @param {string[]} [o.args]
 * @param {string} [o.cwd]
 * @param {string} [o.input]  @param {boolean} [o.terminal]  @param {NodeJS.ReadableStream} [o.stream]
 * @param {string} [o.expected]    what the program should print
 * @param {number} [o.seconds]
 * @param {boolean} [o.deep]       true: always do the second check. false: never
 * @param {(project: any) => {source: string, folder: string, name: string, top: string}} [o.version]   follow an older version of the project, see git.js
 * @param {(commands: string[], file: string) => Promise<boolean>} [o.allow]   asked before commands from a journey.json run for the first time
 * @param {(stop: () => void) => void} [o.onStart]   gives you a function that stops the program
 * @param {(what: string) => void} [o.onState]  @param {(text: string) => void} [o.onBuild]  @param {(text: string, isError: boolean) => void} [o.onOutput]
 */
async function follow(o) {
  const made = {};                                             // the new folder. If something goes wrong, it may not stay
  try { return await work(o, made); } catch (e) { if (made.folder) fs.rmSync(made.folder, { recursive: true, force: true }); throw e; }
}
async function work(o, made) {
  const cwd = o.cwd || process.cwd(), state = o.onState || (() => {}), project = detect(o.targets, cwd), settings = project.settings || {};
  if (project.kind === 'own') await askOnce(project, o.allow);
  if (project.language) return tape(o, project, cwd, made);
  const old = o.version ? o.version(project) : null, how = old ? { source: old.source, folder: old.folder } : {};
  if (old) project.top = old.top;
  const args = o.args && o.args.length ? o.args : project.args || [], home = ownFolder(project.root), folder = made.folder = newFolder(home);
  const small = project.kind === 'files' && !project.plus, name = o.targets[0] && !SOURCE.test(o.targets[0]) ? o.targets[0] : './' + path.basename(project.program);
  const about = { version: 1, name, args, cwd, root: project.root, kind: project.kind, targets: o.targets, date: new Date().toISOString(), own: settings.own, skip: settings.skip, hide: settings.hide, expected: o.expected, code: old ? old.name : undefined };

  state('build');
  let program, second = null, warned = null;
  try {
    if (project.kind === 'files') warned = compilerWarnings(project);
    if (small && o.deep !== false) second = build(project, { ...how, checks: 'memory' }).catch(() => null);
    program = await build(project, { ...how, onLine: o.onBuild });
  } catch (e) {
    if (second) await second;
    if (!(e instanceof BuildError) || !e.card) throw e;
    fs.writeFileSync(path.join(folder, 'build.txt'), e.output || '', { mode: 0o600 });
    e.card.help = explain(e.card, project.root);
    save(folder, about, e.card);
    return { card: e.card, folder, project, about, output: e.output, journey: null };
  }
  about.program = path.join(folder, 'program');                // the next build makes a new file, so this run keeps its own
  try { fs.linkSync(program, about.program); } catch { fs.copyFileSync(program, about.program); }

  state('run');
  const libraries = [...(project.libraries || []), ...(process.env.LD_LIBRARY_PATH ? [process.env.LD_LIBRARY_PATH] : [])].join(':');
  const options = { args, cwd, name, env: libraries ? { LD_LIBRARY_PATH: libraries, CJ_OWN: (project.libraries || []).join(':'), CJ_ROOT: project.base, CJ_TREE: project.tree } : undefined, input: o.input, seconds: o.seconds || settings.stop_after_seconds || 10 };
  // Does it take long? Then we start the normal program beside it. Only that one can tell "slow" from "never ends".
  let normal = null;
  const slow = setTimeout(() => {
    const now = quickLook(path.join(folder, 'run.rec'));
    if (o.deep === false || now.touched || ((o.terminal || o.stream) && now.asked)) return;       // a person typed something: we cannot do that a second time
    normal = build(project, { ...how, checks: 'none' }).then(p => run({ ...options, input: o.input === undefined ? '' : o.input, program: p, folder: path.join(folder, 'plain'), seconds: options.seconds - 1.5 })).catch(() => null).finally(() => fs.rmSync(path.join(folder, 'plain'), { recursive: true, force: true }));
  }, 1000);
  const result = await run({ ...options, program: about.program, folder, terminal: o.terminal, stream: o.stream, events: o.events, first: o.first, onOutput: o.onOutput, onStart: o.onStart });
  clearTimeout(slow);
  if (!result.recording) {
    const missing = /error while loading shared libraries: ([^:]+)/.exec(result.stderr);
    if (missing) throw new BuildError(`The program could not start: it did not find the library ${missing[1]}.`);
    throw new BuildError(`The program ran, but it was not built with my compiler (cj-cc), so I saw nothing.${{ make: ' Does the Makefile use a compiler with its full path, like /usr/bin/gcc? Then write $(CC) there.', cmake: ' Does CMakeLists.txt choose its own compiler? Then take that line out.', own: ' Use {cc} as the compiler in the "build" line of journey.json.' }[project.kind] || ''}`, result.stderr);
  }
  about.modules = keepLibraries(result.recording, folder, project, cwd);
  about.seconds = result.seconds; about.first = !!o.first;
  if (result.input !== undefined) fs.writeFileSync(path.join(folder, 'input.txt'), result.input, { mode: 0o600 });
  fs.writeFileSync(path.join(folder, 'out.txt'), result.stdout, { mode: 0o600 });
  fs.writeFileSync(path.join(folder, 'err.txt'), result.stderr, { mode: 0o600 });

  state('read');
  source.forget(old ? { root: old.top, folder: old.source } : null); useNames(settings.hide);
  const journey = new Journey(about.program, result.recording, { root: project.root, modules: about.modules, own: ownFiles(project.root, settings) });
  let card = makeCard(journey, { ...result, expected: o.expected });
  if (journey.rec.short) card = { ...card, stopped: null, born: null, bad: [], chain: [], more: [] };      // the end was not recorded: we cannot say where it stopped

  // May we run it again? Not if it changed something outside, and not if a person typed something that we did not see.
  // For C++ there is no second check: it does not know what the C++ library set, and would tell wrong things.
  const checkable = !project.plus && ![...journey.files].some(f => PLUS.test(f)), again = checkable && o.deep !== false && !journey.rec.touched && (!journey.rec.asked || result.input !== undefined), repeat = { ...options, input: result.input === undefined ? '' : result.input };
  if (['used_before_set', 'wrong_output', 'ok'].includes(card.status) && (small || o.deep || card.status === 'used_before_set')) {
    if (again || (o.deep && checkable)) {
      state('second check');
      const p = await (second || build(project, { ...how, checks: 'memory' }).catch(() => null)), found = p && await secondCheck(p, { ...repeat, folder: path.join(folder, 'second') });
      fs.rmSync(path.join(folder, 'second'), { recursive: true, force: true });
      if (found && found.fine && card.status === 'used_before_set') card = makeCard(journey, { ...result, expected: o.expected, allSet: true });      // our own idea was wrong: a library set the value
      else if (found && !found.fine) useSecond(card, found, journey);
      else if (card.status === 'used_before_set') card.sure = false;
    } else if (card.status === 'used_before_set') card.sure = false;
  } else if (second) await second;
  const plain = (o.terminal || o.stream) && journey.rec.asked ? null : await normal;
  if (card.status === 'never_ends' && o.deep !== false && !plain) unsure(card, options.seconds, result, journey.rec.touched);
  if (card.status === 'never_ends' && plain && !plain.timedOut && !plain.waiting) {
    card.status = 'too_slow'; card.bad = []; card.chain = [];
    card.why = `the normal program ends after ${plain.seconds.toFixed(1)} seconds, but recording makes it slower. Give it more time, for example: --seconds ${Math.max(60, 2 * options.seconds)}`;
  }
  card.leaks = leaks(result.report, journey);
  if (result.left.length) card.left = result.left;             // processes that the program started and that still run
  if (project.added) card.added = project.added;
  card.help = explain(card, project.root);
  if (warned) card.warnings = useful(await warned, card, journey);
  card.engine = `clang ${findClang().version}, full recording`;
  offer(card, project, about, o);
  save(folder, about, card, journey);
  forgetOld(home);
  return { card, folder, project, about, result, journey };
}

// Python and other languages with objects: they have a recorder of their own, see engine/tape
async function tape(o, project, cwd, made) {
  const { followTape, textsOf } = require('./tape/session');
  const old = o.version ? o.version(project) : null;            // an older version: the same program, from our copy in .journey/before
  if (old) project = moved(project, old);
  const home = ownFolder(old ? project.home : project.root), folder = made.folder = newFolder(home), args = o.args && o.args.length ? o.args : project.args || [];
  const about = { version: 1, name: project.shown, tests: project.tests || undefined, args, cwd: project.cwd || cwd, root: project.root, kind: project.kind, targets: o.targets, date: new Date().toISOString(), hide: project.settings && project.settings.hide, expected: o.expected, code: old ? old.name : undefined };
  const r = await followTape(o, project, about, folder);
  if (!r.card) throw new BuildError(`The program could not start.`, r.result.stderr);
  if (r.output) fs.writeFileSync(path.join(folder, 'build.txt'), r.output, { mode: 0o600 });
  const file = r.card.stopped && r.card.stopped.file;
  if (r.journey) offer(r.card, project, about, o);
  write(folder, about, r.card, r.journey ? textsOf(r.journey) : file ? { [file]: source.lines(file).join('\n') } : {});
  forgetOld(home);
  return { ...r, folder, project, about };
}

/** The same project in the folder of an older version. It keeps its own Python, Node.js or Java. */
// A program with a problem, in git: did it work in an older version? Then Compare shows the first difference
function offer(card, project, about, o) {
  if (card.status === 'ok' || o.deep === false || o.version) return;
  try { card.before = require('./git').compareWith(project.root, { ...about, cwd: o.cwd || process.cwd() }) || undefined; } catch { /* no git here */ }
}
function moved(project, old) {
  const { older } = LANGUAGES[project.language], to = f => (path.isAbsolute(f) && inside(old.top, f) ? path.join(old.source, path.relative(old.top, f)) : f), files = project.files.map(to);
  if (files.some(f => !fs.existsSync(f))) throw new BuildError(`The older version has no file ${path.relative(project.root, project.files.find(f => !fs.existsSync(to(f))))}.`);
  return { ...project, home: project.root, root: to(project.root), files, program: files[0], target: project.target.map(to), env: older ? older(project, old.top, old.source) : {}, cwd: project.target[0] === '-m' ? to(project.root) : undefined };
}

// The libraries of the project that the program used: we keep them too, because the next build changes them.
function keepLibraries(recording, folder, project, cwd) {
  const file = recording + '.modules', out = [];
  if (!(project.libraries || []).length || !fs.existsSync(file)) return out;
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^([0-9a-f]+) (.+)$/.exec(l), from = m && path.resolve(cwd, m[2]), base = m && parseInt(m[1], 16), same = out.find(x => x.from === from);
    if (!m || out.some(x => x.from === from && x.base === base) || !project.libraries.some(d => inside(d, from)) || !fs.existsSync(from)) continue;
    const kept = same ? same.file : path.join(folder, `library-${out.length + 1}.so`);
    if (!same) try { fs.linkSync(from, kept); } catch { fs.copyFileSync(from, kept); }
    out.push({ base, from, file: kept });
  }
  return out;
}

// What the second check found goes on the card.
function useSecond(card, found, journey) {
  const end = p => ({ file: p.file, line: p.line, text: source.line(p.file, p.line).trim() }), old = card.status === 'used_before_set' ? card.chain : [];
  const known = old.find(c => c.kind === 'never'), start = known || found.way.find(w => w.kind === 'never');
  if (known) found.way = found.way.filter(w => w.kind !== 'never');
  if (card.status === 'wrong_output') card.also = card.why;
  card.status = 'used_before_set'; card.sure = true; card.trail = 'complete';
  card.stopped = { ...end(found.used), step: -1 };
  const name = card.bad.length && old.length ? card.bad[0].name : start && start.name;
  card.why = `${name || 'a value'} was used here, but nobody ever set it`;
  if (!old.length) card.bad = name ? [{ name, value: 'never set' }] : [];
  const chain = [...old, ...found.way.map(w => ({ ...end(w), kind: w.kind, why: words.stop({ kind: w.kind, name: w.name }, w.name || 'the value'), made: w.kind === 'never', step: -1 }))], seen = new Set();
  card.chain = chain.filter(c => { const k = c.file + ':' + c.line; if (seen.has(k)) return false; seen.add(k); return true; });
  card.born = start ? end(start) : card.born || card.stopped;
  for (const p of [card.stopped, ...card.chain]) if (p.step < 0) p.step = journey.steps.findLastIndex(s => s.file === p.file && s.line === p.line);
}

// The normal compiler also knows many mistakes. We ask it at the same time, without building anything.
function compilerWarnings(project) {
  return new Promise(ok => execFile(project.plus ? plusOf(findClang()) : findClang().name, [...WARN, ...(project.flags || []).filter(f => /^-(I|D|U|std|include|isystem)/.test(f) || f.startsWith('/')), ...project.files], { cwd: project.root, timeout: 10000, maxBuffer: 1 << 24 }, (e, out, err) => ok(warnings(err || '', project.root))));
}
// Three at most: first those on the lines of the card, then those on lines that ran.
function useful(list, card, journey) {
  const key = p => p.file + ':' + p.line, onCard = new Set([card.stopped, card.born, ...card.chain].filter(Boolean).map(key)), ran = new Set(journey.steps.map(key));
  const rank = w => (onCard.has(key(w)) ? 0 : ran.has(key(w)) ? 1 : 2);
  return list.filter(w => rank(w) < 2 || card.status === 'ok').sort((a, b) => rank(a) - rank(b)).slice(0, 3).map(w => ({ ...w, code: source.line(w.file, w.line).trim() }));
}

// Memory that was not given back. A small note, not an error.
function leaks(report, journey) {
  const m = /SUMMARY: AddressSanitizer: (\d+) byte\(s\) leaked in (\d+) allocation/.exec(report);
  if (!m) return null;
  const places = [];
  for (const part of report.split(/\n\s*\n/)) {
    if (!/^(Direct) leak of/m.test(part)) continue;
    for (const f of part.matchAll(/#\d+ 0x[0-9a-f]+\s+\((.*?)\+0x([0-9a-f]+)\)/g)) { const p = journey.dwarf.place(journey.elf.addressIn(f[1], parseInt(f[2], 16))); if (journey.files.has(p.file) && p.line) { places.push({ file: p.file, line: p.line, text: source.line(p.file, p.line).trim() }); break; } }
  }
  return { bytes: Number(m[1]), blocks: Number(m[2]), places: places.slice(0, 5) };
}

// ---------------------------------------------------------------- which files belong to the project?

function ownFiles(root, settings) {
  const own = (settings.own || []).map(pattern), skip = (settings.skip || []).map(pattern);
  if (!own.length && !skip.length) return undefined;
  return file => { const f = path.relative(root, file); return inside(root, file) && (!own.length || own.some(p => p.test(f))) && !skip.some(p => p.test(f)); };
}
const pattern = p => new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\u0001/g, '.*') + '$');

// ---------------------------------------------------------------- trust

// journey.json holds commands. A project from the internet could hold bad ones. So we show them and ask, once for each text.
async function askOnce(project, allow) {
  const file = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'code-journey', 'allowed.json');
  const key = crypto.createHash('sha256').update(project.root + '\0' + project.commands.join('\0')).digest('hex');
  let list = [];
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* nothing allowed yet */ }
  if (list.includes(key)) return;
  if (!allow || !(await allow(project.commands, path.join(project.root, 'journey.json')))) throw new BuildError('Stopped: the commands in journey.json were not allowed.');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify([...list, key]), { mode: 0o600 });
}

// ---------------------------------------------------------------- saved runs

const runsFolder = home => path.join(home, 'runs');
function newFolder(home) {
  const base = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  fs.mkdirSync(runsFolder(home), { recursive: true, mode: 0o700 });
  for (let n = 0; ; n++) {                                     // two runs can start in the same second. Only one of them can make the folder
    const f = path.join(runsFolder(home), base + (n ? '-' + n : ''));
    try { fs.mkdirSync(f, { mode: 0o700 }); return f; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}
function save(folder, about, card, journey) {
  const texts = {};
  for (const f of journey ? journey.files : card.stopped ? [card.stopped.file] : []) texts[f] = source.lines(f).join('\n');
  write(folder, about, card, texts);
}
function write(folder, about, card, texts) {
  card.input = about.args; card.sources = Object.fromEntries(Object.entries(texts).map(([f, t]) => [f, crypto.createHash('sha256').update(t).digest('hex').slice(0, 16)]));
  const put = (name, x) => fs.writeFileSync(path.join(folder, name), JSON.stringify(x, null, 1), { mode: 0o600 });
  put('sources.json', texts); put('card.json', card); put('run.json', about);
}
/** All saved runs of a project, the newest first. */
function savedRuns(root) {
  const f = runsFolder(path.join(root, '.journey'));
  if (!fs.existsSync(f)) return [];
  return fs.readdirSync(f).filter(x => fs.existsSync(path.join(f, x, 'run.json'))).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map(x => path.join(f, x));
}
// A recording can hold secret values, so it does not stay for ever: only the last ten, none older than a week, and not more than 1 GB together.
function forgetOld(home) {
  const old = Date.now() - KEEP_DAYS * 86400e3;
  let bytes = 0;
  savedRuns(path.dirname(home)).forEach((f, i) => {
    for (const x of fs.readdirSync(f)) bytes += fs.lstatSync(path.join(f, x)).blocks * 512;
    if (i >= KEEP_RUNS || (i && (bytes > KEEP_BYTES || fs.statSync(path.join(f, 'run.json')).mtimeMs < old))) fs.rmSync(f, { recursive: true, force: true });
  });
  // Runs that never came to their end, for example because the computer was switched off
  const all = runsFolder(home), yesterday = Date.now() - 86400e3;
  for (const x of fs.readdirSync(all)) { const f = path.join(all, x); if (/^\d{4}-\d\d-\d\d-/.test(x) && !fs.existsSync(path.join(f, 'run.json')) && fs.statSync(f).mtimeMs < yesterday) fs.rmSync(f, { recursive: true, force: true }); }
}

/** Opens a saved run again. */
function openRun(folder) {
  const read = n => JSON.parse(fs.readFileSync(path.join(folder, n), 'utf8')), about = read('run.json'), card = read('card.json'), sources = read('sources.json');
  source.remember(sources);                                    // show the code as it was in this run, even if it was changed later
  const text = n => (fs.existsSync(path.join(folder, n)) ? fs.readFileSync(path.join(folder, n), 'utf8') : '');
  if (about.language) { const { read: play } = require('./tape/session'); useNames(about.hide); return { about, card, sources, journey: card.status === 'build_failed' || !fs.existsSync(path.join(folder, 'run.tape')) ? null : play(folder, about.language), folder, stderr: text('err.txt'), build: text('build.txt'), stdout: text('out.txt') }; }
  const recording = path.join(folder, 'run.rec');
  const journey = card.status === 'build_failed' || !fs.existsSync(recording) ? null : new Journey(about.program, recording, { root: about.root, modules: about.modules, own: ownFiles(about.root, about) });
  useNames(about.hide);
  return { about, card, sources, journey, folder, stderr: text('err.txt'), build: text('build.txt'), stdout: text('out.txt') };
}

module.exports = { follow, savedRuns, openRun, ownFiles, pattern };
