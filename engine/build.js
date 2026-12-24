'use strict';
// Finds out how a project is built, and builds it a second time with our recorder.
// The files of the user are never changed: everything happens in the folder .journey inside the project.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { LANGUAGES, languageOf, rootOf } = require('./tape/languages');

const WRAPPER = path.resolve(__dirname, '../recorder/cj-cc'), WRAPPER_PLUS = path.resolve(__dirname, '../recorder/cj-c++'), RECORDER = ['cj-c++', 'plus.h', 'recorder.c', 'library.def', 'recorder-plus.cc', 'library-plus.def'].map(f => path.join(path.dirname(WRAPPER), f));
const SOURCE = /\.(?:c|cc|cpp|cxx|c\+\+|C)$/, PLUS = /\.(?:cc|cpp|cxx|c\+\+|C)$/;             // files with C or C++, and only those with C++
const LEAVE_OUT = new Set(['.git', '.journey', 'node_modules', '.svn', '.hg', '.vscode']);
const MADE_BY_A_BUILD = /\.(o|obj|lo|la|a|so|d|gcno|gcda|gch|pch)$/;

// make gives the name of the compiler to the shell without quotes. So it may not contain a space: then we use a link in a temporary folder.
function wrapperForMake(wrapper = WRAPPER) {
  if (!/[^\w./+@%:,=-]/.test(wrapper)) return wrapper;
  if (!wrapperForMake.folder) {
    const folder = wrapperForMake.folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-link-'));
    for (const w of [WRAPPER, WRAPPER_PLUS]) fs.symlinkSync(w, path.join(folder, path.basename(w)));
    process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
  }
  return path.join(wrapperForMake.folder, path.basename(wrapper));
}

class BuildError extends Error {
  constructor(message, output = '', card = null) { super(message); this.output = output; this.card = card; }
}

const QUIET = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };              // git must not even refresh its own list of files
const exists = f => fs.existsSync(f);
const inside = (root, f) => { const r = path.relative(root, f); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
function upwards(from, test) { for (let d = path.resolve(from); ; d = path.dirname(d)) { const x = test(d); if (x) return x; if (d === path.dirname(d)) return null; } }

// Which clang do we use? Version 14 is the oldest that can record.
function findClang() {
  if (findClang.found !== undefined) return findClang.found;
  for (const name of [process.env.CJ_CLANG, 'clang', ...[21, 20, 19, 18, 17, 16, 15, 14].map(n => 'clang-' + n)]) {
    const m = name && /clang version (\d+)([.\d]*)/.exec(String(spawnSync(name, ['--version']).stdout || ''));
    if (m && Number(m[1]) >= 14) return findClang.found = { name: fullPath(name), version: m[1] + m[2] };
  }
  return findClang.found = null;
}

/** The C++ compiler that belongs to this clang: clang-18 -> clang++-18 */
function plusOf(clang) {
  const name = clang.name.replace(/clang(-\d+)?$/, 'clang++$1');
  return [name, name.replace(/-\d+$/, '')].find(n => exists(n)) || null;
}
function fullPath(name) { return name.includes('/') ? path.resolve(name) : (process.env.PATH || '').split(':').map(d => path.join(d || '.', name)).find(exists) || name; }

// Many build files do not use $(CC), they say "gcc". So we put a folder in front of the PATH, in which every name of a compiler is ours.
const COMPILERS = ['cc', 'gcc', 'clang', 'c99', 'c++', 'g++', 'clang++'];
function compilerFolder(key) {
  const folder = path.join(key, 'compilers');
  fs.mkdirSync(folder, { recursive: true });
  for (const n of COMPILERS) if (!exists(path.join(folder, n))) { fs.rmSync(path.join(folder, n), { force: true }); fs.symlinkSync(WRAPPER, path.join(folder, n)); }
  return folder;
}

// The folder for our own files. It ignores itself in git, so we do not have to change the .gitignore of the user.
function ownFolder(root) {
  const f = path.join(root, '.journey');
  try {
    if (!exists(path.join(f, '.gitignore'))) { fs.mkdirSync(f, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(f, '.gitignore'), '*\n'); }
    fs.accessSync(f, fs.constants.W_OK);
  } catch (e) {
    if (e.code === 'ENOSPC') throw new BuildError('The disk is full. I need room for the recording.');
    throw new BuildError(`I may not write in ${root}. I need a folder there for my own files (.journey). Copy the project to a folder of your own and try again.`);
  }
  return f;
}

/** How is this project built? Only looks, changes nothing.
 *  @param {string[]} targets  "./bill", or one or more .c files and options for the compiler, for example -lcurl */
function detect(targets, cwd = process.cwd()) {
  const files = targets.filter(t => SOURCE.test(t)).map(t => path.resolve(cwd, t));
  const language = languageOf(targets);
  if (language) return tapeProject(language, targets, cwd);
  if (targets.some(t => /\.(rs|go|rb|cs|kt|swift|php|tsx|jsx)$/.test(t))) throw new BuildError(`I cannot follow this language yet. I know C, C++, ${Object.values(LANGUAGES).map(l => l.name).join(', ').replace(/, (\w+)$/, ' and $1')}.`);
  if (files.length) {
    for (const f of files) if (!exists(f)) throw new BuildError(`There is no file ${path.relative(cwd, f)}${near(f)}`);
    const root = path.dirname(files[0]);
    // Places in options are meant from the folder in which the user is: -Iinclude
    const flags = targets.filter(t => !SOURCE.test(t)).map((t, i, all) => { const m = /^(-[IL])(.+)$/.exec(t); return m ? m[1] + path.resolve(cwd, m[2]) : exists(path.resolve(cwd, t)) && (!i || /^-[IL]$|^-include$|^-isystem$/.test(all[i - 1]) || /\.(a|o|so)$/.test(t)) ? path.resolve(cwd, t) : t; });
    const plus = files.some(f => PLUS.test(f));
    return { kind: 'files', root, files, flags, plus, program: path.join(root, path.basename(files[0]).replace(SOURCE, '')), commands: [`${plus ? 'c++' : 'cc'} ${[...files.map(f => path.relative(root, f)), ...flags].join(' ')}`] };
  }
  if (targets[0] && isFolder(path.resolve(cwd, targets[0]))) throw new BuildError(`${targets[0]} is a folder. Give me the program or the .c file${proposal(path.resolve(cwd, targets[0]), cwd)}`);
  const program = targets[0] ? path.resolve(cwd, targets[0]) : null, start = program && exists(path.dirname(program)) ? path.dirname(program) : cwd;

  const own = upwards(start, d => exists(path.join(d, 'journey.json')) && d);
  if (own) {
    let settings;
    try { settings = JSON.parse(fs.readFileSync(path.join(own, 'journey.json'), 'utf8')); } catch (e) { throw new BuildError(`journey.json cannot be read: ${e.message}`); }
    const run = (settings.run || '').split(/\s+/).filter(Boolean), p = program || (run[0] ? path.resolve(own, run[0]) : null);
    if (settings.build && p) return { kind: 'own', root: own, program: p, settings, commands: [settings.build], args: run.slice(1).filter(a => a !== '{input}') };
  }
  if (!program) throw new BuildError('Which program? For example: cj run ./bill butter');

  const cache = upwards(start, d => exists(path.join(d, 'CMakeCache.txt')) && d);
  if (cache) {
    const m = /^CMAKE_HOME_DIRECTORY:INTERNAL=(.*)$/m.exec(fs.readFileSync(path.join(cache, 'CMakeCache.txt'), 'utf8'));
    if (m && exists(m[1])) return cmake(m[1], program, path.relative(cache, program));
  }
  const make = upwards(start, d => { const f = ['GNUmakefile', 'makefile', 'Makefile'].find(x => exists(path.join(d, x))); return f && { root: d }; });
  if (make) return { kind: 'make', root: make.root, base: baseOf(make.root), program, commands: ['make CC=cj-cc CXX=cj-c++'] };
  const lists = upwards(start, d => exists(path.join(d, 'CMakeLists.txt')) && d);
  if (lists) return cmake(lists, program, path.basename(program));

  // No build file: take the .c or .cpp file with the same name, and all files beside it that have no main() of their own.
  const beside = fs.readdirSync(start).filter(f => SOURCE.test(f)), mine = beside.find(f => f.replace(SOURCE, '') === path.basename(program)) || path.basename(program) + '.c', hasMain = f => /\bmain\s*\(/.test(fs.readFileSync(path.join(start, f), 'utf8'));
  const main = beside.includes(mine) ? mine : beside.filter(hasMain).length === 1 ? beside.find(hasMain) : null;
  if (!exists(program) && main !== mine) throw new BuildError(`There is no program ${targets[0]}${near(program) || proposal(start, cwd)}`);
  if (!main) throw new BuildError(`I do not know how to build ${path.basename(program)}. Give me the .c file (cj run bill.c), or write a journey.json with "build" and "run".`);
  const all = [main, ...beside.filter(f => f !== main && PLUS.test(f) === PLUS.test(main) && !hasMain(f))].map(f => path.join(start, f)), plus = PLUS.test(main);
  return { kind: 'files', root: start, files: all, plus, program, commands: [`${plus ? 'c++' : 'cc'} ${all.map(f => path.basename(f)).join(' ')}`] };
}
// main.py: nothing is built. The program is started with a recorder of its own.
function tapeProject(language, targets, cwd) {
  const file = (language.fileOf && language.fileOf(targets, cwd)) || path.resolve(cwd, targets.find(t => language.files.test(t)));
  if (file !== cwd && !exists(file)) throw new BuildError(`There is no file ${path.relative(cwd, file)}${near(file)}`);
  const root = rootOf(file === cwd ? path.join(cwd, 'x') : file, language.signs), tool = language.find(root, file);
  if (!tool) throw new BuildError((language.missingFor && language.missingFor(file)) || language.missing);
  let settings;
  try { settings = JSON.parse(fs.readFileSync(path.join(root, 'journey.json'), 'utf8')); } catch { settings = {}; }
  return { kind: 'script', language: language.id, name: language.name, root, files: [file], target: [file], tool, settings, shown: path.relative(root, file), program: file, commands: [], ...(language.project ? language.project(file, root, targets, cwd, tool) : {}) };
}
const isFolder = f => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const hasMainIn = f => { try { return /\bmain\s*\(/.test(fs.readFileSync(f, 'utf8')); } catch { return false; } };
function proposal(folder, cwd) {                               // what could the user mean?
  const all = fs.readdirSync(folder).filter(f => SOURCE.test(f) && hasMainIn(path.join(folder, f)));
  return all.length ? `. For example: cj run ${path.relative(cwd, path.join(folder, all[0]))}` : '.';
}
function near(file) {                                          // a name that is almost the same
  const mine = path.basename(file).toLowerCase(), folder = path.dirname(file), close = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, k = 0; while (i < a.length && a[i] === b[i]) i++; while (k < Math.min(a.length, b.length) - i && a.at(-1 - k) === b.at(-1 - k)) k++; return Math.max(a.length, b.length) - i - k <= 2; };
  const found = isFolder(folder) ? fs.readdirSync(folder).find(f => f !== path.basename(file) && close(f.toLowerCase(), mine) && (!SOURCE.test(mine) || SOURCE.test(f))) : null;
  return found ? `. Did you mean ${found}?` : '';
}
// The program calls a function that is not in the given files. Does a file beside them have it?
function whoHas(names, files) {
  const folder = path.dirname(files[0]), out = [];
  for (const f of fs.readdirSync(folder).filter(x => SOURCE.test(x) && PLUS.test(x) === PLUS.test(files[0])).map(x => path.join(folder, x))) {
    if (files.includes(f) || hasMainIn(f)) continue;
    const text = fs.readFileSync(f, 'utf8').replace(/\/\*[^]*?\*\/|\/\/.*|"(?:\\.|[^"\\\n])*"/g, ' '), has = names.filter(n => PLUS.test(f) && new RegExp(`\\b${n.split('::').slice(-2).join('::')}\\s*\\([^;{}]*\\)[^;{}]*[{:]`).test(text) || new RegExp(`^[\\w\\s*]*\\b${n}\\s*(?:\\([^;{}]*\\)\\s*{|(?:\\[[^\\]]*\\]\\s*)*(?:=|;))`, 'm').test(text) && !new RegExp(`^\\s*extern\\b[^;]*\\b${n}\\b`, 'm').test(text));
    if (has.length) out.push({ file: f, name: has[0] });
  }
  return out;
}
// A Makefile may use files outside its own folder, for example ../include. Then we also need the folder above: the whole git project.
function baseOf(root) {
  const outside = fs.readdirSync(root).some(f => /^(GNUm|M|m)akefile$|\.mk$/.test(f) && /\.\.\//.test(fs.readFileSync(path.join(root, f), 'utf8')));
  return outside ? gitTop(root) || root : root;
}
function gitTop(folder) { const r = spawnSync('git', ['-C', folder, 'rev-parse', '--show-cdup'], { env: QUIET }); return r.status ? null : path.resolve(folder, r.stdout.toString().trim() || '.'); }
function cmake(root, program, relative) { return { kind: 'cmake', root, program, relative, commands: ['cmake -DCMAKE_C_COMPILER=cj-cc -DCMAKE_CXX_COMPILER=cj-c++', 'cmake --build'] }; }

// ---------------------------------------------------------------- the copy

function listFiles(root) {
  const tracked = new Set(), git = spawnSync('git', ['-C', root, 'ls-files', '-z'], { maxBuffer: 1 << 28, env: QUIET });
  if (git.status === 0) for (const f of git.stdout.toString().split('\0')) if (f) tracked.add(f);
  const out = [], walk = d => {
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (LEAVE_OUT.has(e.name) || (e.isDirectory() && exists(path.join(root, f, 'CMakeCache.txt')))) continue;
      if (e.isDirectory()) walk(f);
      else if (e.isSymbolicLink() || e.isFile()) { if (tracked.has(f) || !(MADE_BY_A_BUILD.test(e.name) || isProgram(path.join(root, f)))) out.push(f); }
    }
  };
  walk('');
  return out;
}
function isProgram(f) {
  let fd;
  try { if (path.extname(f) && !/\.out$/.test(f)) return false; fd = fs.openSync(f, 'r'); const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); return b.toString('latin1') === '\x7fELF'; } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// Copies only what changed since the last time, so the next build is quick.
function copyProject(root, to) {
  const index = to + '.files.json', files = listFiles(root);
  let old = {};
  try { old = JSON.parse(fs.readFileSync(index, 'utf8')); } catch { fs.rmSync(to, { recursive: true, force: true }); }
  const now = {};
  for (const f of files) {
    const from = path.join(root, f), target = path.join(to, f), s = fs.lstatSync(from), stamp = `${s.size}:${s.mtimeMs}`;
    now[f] = stamp;
    if (old[f] === stamp && exists(target)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.rmSync(target, { force: true });
    if (s.isSymbolicLink()) { fs.symlinkSync(fs.readlinkSync(from), target); continue; }
    fs.copyFileSync(from, target);
    fs.chmodSync(target, s.mode | 0o200);
    fs.utimesSync(target, s.atime, old[f] ? new Date() : s.mtime);
  }
  for (const f of Object.keys(old)) if (!(f in now)) fs.rmSync(path.join(to, f), { force: true });
  fs.mkdirSync(to, { recursive: true });
  fs.writeFileSync(index, JSON.stringify(now));
}

// ---------------------------------------------------------------- the build

function command(program, args, options, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] }), out = [];
    for (const s of [child.stdout, child.stderr]) s.on('data', d => { out.push(d); if (onLine) onLine(d.toString()); });
    child.on('error', reject);
    child.on('close', code => resolve({ code, output: Buffer.concat(out).toString() }));
  });
}

async function locked(folder, work) {                          // two builds at the same time would destroy each other
  const lock = path.join(folder, 'build.lock');
  for (let t = 0; ; t++) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch {
      let alive = false;
      try { process.kill(Number(fs.readFileSync(lock, 'utf8')) || 0, 0); alive = true; } catch { /* the other one is gone */ }
      if (!alive) { fs.rmSync(lock, { force: true }); continue; }
      if (t > 1200) throw new BuildError('Another build of this project is still running.');
      await new Promise(ok => setTimeout(ok, 100));
    }
  }
  try { return await work(); } finally { fs.rmSync(lock, { force: true }); }
}

/** Builds the project with our compiler. Gives back the path of the new program.
 *  @param {ReturnType<typeof detect>} project
 *  @param {{checks?: ''|'memory'|'none', onLine?: (text: string) => void, source?: string, folder?: string}} [o]
 *  source: build the files in this folder instead (an older version of the project, with everything from project.base on) */
async function build(project, o = {}) {
  const clang = findClang();
  if (!clang) throw new BuildError('This tool needs the C compiler "clang", version 14 or newer. On Ubuntu or Debian: sudo apt install clang');
  const plus = plusOf(clang);
  if (project.plus && !plus) throw new BuildError('This tool needs the C++ compiler "clang++". On Ubuntu or Debian: sudo apt install clang');
  const checks = o.checks || '', home = ownFolder(project.root), key = path.join(home, 'build', (o.folder || 'now') + (checks && '-' + checks)), base = o.source ? project.top || project.root : project.base || project.root, source = o.source || base, inner = path.relative(base, project.root);
  fs.mkdirSync(key, { recursive: true });
  const version = execFileSync('cksum', [WRAPPER, ...RECORDER]).toString().replace(/ .*/gm, '').trim() + ' ' + clang.version, stamp = path.join(key, 'made-by');
  if (!exists(stamp) || fs.readFileSync(stamp, 'utf8') !== version) { for (const f of fs.readdirSync(key)) fs.rmSync(path.join(key, f), { recursive: true, force: true }); fs.writeFileSync(stamp, version); }

  return locked(key, async () => {
    const tree = path.join(key, 'tree'), env = { ...process.env, CJ_CHECKS: checks, CJ_CLANG: clang.name, CJ_CLANG_PLUS: plus || '', ASAN_OPTIONS: 'detect_leaks=0', MSAN_OPTIONS: 'exitcode=0', DEBUGINFOD_URLS: '', PATH: compilerFolder(key) + ':' + process.env.PATH }, jobs = String(Math.max(1, Math.ceil(os.cpus().length / 2)));
    delete env.CJ_FILE; delete env.MAKEFLAGS;
    let program, result;
    if (project.kind === 'files') {
      const files = project.files.map(f => path.join(source, path.relative(base, f))).filter((f, i) => !i || exists(f));
      program = path.join(key, path.basename(project.program));
      if (o.source) env.CJ_MAP = `${source}=${base}`;
      const flags = (project.flags || []).map(f => (o.source ? f.split(base).join(source) : f));
      for (let more; ;) {
        const go = more => command(project.plus ? WRAPPER_PLUS : WRAPPER, ['-o', program, ...files, ...flags, ...more, '-lm'], { cwd: path.join(source, inner), env }, o.onLine);
        result = await go([]);
        if (result.code && project.plus && !flags.some(f => /^-std=/.test(f)) && /error:/.test(result.output)) for (const newer of ['-std=c++20', '-std=c++23']) {       // the program may be written in a newer C++ than the compiler takes by itself
          const again = await go([newer]);
          if (!again.code) { flags.push(newer); project.flags = [...(project.flags || []), newer]; project.commands = project.commands.map(c => `${c} ${newer}`); result = again; break; }
        }
        const missing = result.code ? [...new Set([...result.output.matchAll(/undefined (?:reference to|symbol:?) [`'"]?(\w+(?:::~?\w+)*)/g)].map(m => m[1]))] : [];
        if (!missing.length || !(more = whoHas(missing, files)).length) break;
        for (const m of more) { files.push(m.file); const added = project.added || (project.added = []), f = path.basename(m.file); if (!added.some(a => a.file === f)) added.push({ file: f, name: m.name }); }
      }
    } else if (project.kind === 'cmake') {
      if (o.source) env.CJ_MAP = `${source}=${base}`;
      result = exists(path.join(tree, 'CMakeCache.txt')) ? { code: 0, output: '' } : await command('cmake', ['-S', path.join(source, inner), '-B', tree, `-DCMAKE_C_COMPILER=${WRAPPER}`, `-DCMAKE_CXX_COMPILER=${WRAPPER_PLUS}`, '-DCMAKE_BUILD_TYPE=Debug'], { env }, o.onLine);
      if (!result.code) result = await command('cmake', ['--build', tree, '-j', jobs], { env }, o.onLine);
      program = [path.join(tree, project.relative), ...find(tree, path.basename(project.program))].find(exists);
    } else {
      copyProject(source, tree);
      env.CJ_MAP = `${tree}=${base}`;
      program = path.join(tree, path.relative(base, project.program));
      const place = path.join(tree, inner);
      if (project.kind === 'own') result = await command('sh', ['-c', project.settings.build.replace(/\{cc\}/g, `'${WRAPPER}'`).replace(/\{c\+\+\}/g, `'${WRAPPER_PLUS}'`)], { cwd: place, env: { ...env, CC: wrapperForMake(), CXX: wrapperForMake(WRAPPER_PLUS) } }, o.onLine);
      else {
        const compilers = [`CC=${wrapperForMake()}`, `CXX=${wrapperForMake(WRAPPER_PLUS)}`];
        result = await command('make', ['-j', jobs, ...compilers], { cwd: place, env }, o.onLine);
        if (!result.code && !exists(program)) result = await command('make', ['-j', jobs, ...compilers, path.relative(place, program)], { cwd: place, env }, o.onLine);
      }
    }
    if (project.kind !== 'files') { project.tree = tree; project.base = project.base || project.root; }
    project.libraries = project.kind === 'files' ? [] : [...new Set(find(tree, /\.so(\.\d+)*$/).map(f => path.dirname(f)))];
    const output = result.output.split(tree).join(base).split(source).join(base);
    const name = path.basename(project.program), noRule = /No rule to make target ['`]([^']+)['`]/.exec(output), wrongName = project.kind !== 'files' && (result.code ? noRule && path.basename(noRule[1]) === name && !/ needed by /.test(output) : !program || !exists(program));
    if (wrongName) { const all = programsIn(tree).map(f => path.relative(tree, f)); throw new BuildError(`The build does not make ${name}.${all.length ? ` It makes: ${all.slice(0, 8).join(', ')}` : ''}`, all.length ? '' : output); }
    if (result.code) throw new BuildError('The program could not be built.', output, failedCard(output, project.root));
    return program;
  });
}
function programsIn(tree) {                                    // the programs that a build made, without its small helper files
  return find(tree, /^[^.]+(\.out)?$/).filter(f => { if (!isProgram(f)) return false; try { return fs.statSync(f).mode & 0o100; } catch { return false; } });
}
function find(folder, name) {
  const out = [];
  for (const e of exists(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : []) {
    if (e.name === 'CMakeFiles') continue;
    if (e.isDirectory()) out.push(...find(path.join(folder, e.name), name)); else if (typeof name === 'string' ? e.name === name : name.test(e.name)) out.push(path.join(folder, e.name));
  }
  return out;
}

// The first message of the compiler as a card
function failedCard(output, root) {
  const m = /^(\S[^\n:]*):(\d+):\d+: (?:fatal )?error: (.*)$/m.exec(output), missing = /undefined (?:reference to|symbol:?) [`'"]?(\w+(?:::~?\w+)*)/.exec(output);
  const card = { version: 2, status: 'build_failed', stopped: null, bad: [], chain: [], born: null, trail: 'complete', expected: null, printed: null, notes: [], why: 'the program could not be built' };
  if (m) {
    const file = path.resolve(root, m[1]);
    card.why = m[3];
    let text = '';
    try { text = fs.readFileSync(file, 'utf8').split('\n')[m[2] - 1].trim(); } catch { /* a file made by the build */ }
    card.stopped = card.born = { file, line: Number(m[2]), text };
  } else if (missing) card.why = `nobody wrote the function ${missing[1]}()`;
  return card;
}

module.exports = { SOURCE, PLUS, plusOf, gitTop, QUIET, isProgram, MADE_BY_A_BUILD, detect, build, findClang, ownFolder, BuildError, WRAPPER, inside, upwards };
