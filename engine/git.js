'use strict';
// Takes an older version of the project out of git, into our own folder .journey/before/<version>.
// We only read from git. The files of the user, the list of changed files and the branches stay as they are.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { BuildError, ownFolder, gitTop, QUIET, isProgram, MADE_BY_A_BUILD } = require('./build');

const git = (folder, ...words) => spawnSync('git', ['-C', folder, ...words], { env: QUIET, maxBuffer: 1 << 28 });

/** Which version is meant by a name like HEAD, HEAD~2 or main?  @returns {{top: string, id: string, title: string}} */
function findVersion(root, name) {
  const top = gitTop(root);
  if (!top) throw new BuildError('This project is not in git, so there is no older version. You can compare two inputs: cj compare --good … --bad …');
  const r = git(root, 'rev-parse', '--verify', '--quiet', '--end-of-options', name + '^{commit}');
  if (r.status) throw new BuildError(name === 'HEAD' ? 'This project has no commit in git yet.' : `git does not know a version with the name ${name}.`);
  const id = r.stdout.toString().trim();
  return { top, id, title: git(root, 'log', '-1', '--format=%s', id).stdout.toString().trim() };
}

/** The version that could have worked: the last commit, if something was changed since then, or else the commit before it. null: there is none */
function versionBefore(root) {
  const has = name => !git(root, 'rev-parse', '--verify', '--quiet', name + '^{commit}').status;
  if (!has('HEAD')) return null;
  if (git(root, 'diff', '--no-ext-diff', '--quiet', 'HEAD', '--', '.').status === 1) return { name: 'HEAD', words: 'your last commit' };
  return has('HEAD~1') ? { name: 'HEAD~1', words: 'the commit before the last one' } : null;
}
/** For the card of a program with a problem: how to compare it with this version */
function compareWith(root, about) {
  const v = versionBefore(root), word = w => (/^[\w./=:+@%,-]+$/.test(w) ? w : `'${String(w).replace(/'/g, "'\\''")}'`), { targets, args, cwd } = about;
  return v && targets && targets.length ? { ...v, targets, args, cwd, command: ['cj compare', ...(v.name === 'HEAD' ? [] : ['--before', v.name]), ...targets.map(word), ...(args.length && !/^-m$/.test(targets[0]) && targets.length > 1 ? ['--'] : []), ...args.map(word)].join(' ') } : null;
}

const PACKAGES = ['.journey', 'node_modules', '.git', '__pycache__', '.venv', '.tox', '.mypy_cache', '.pytest_cache', '.gradle'];      // nothing of these is copied

/** The packages of other people stay where they are: the older version gets links to them. A package that is a part of this project (npm workspaces) must be the older one too. */
function linkPackages(from, to, top, old) {
  if (fs.existsSync(to)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.name[0] === '@' && e.isDirectory()) { linkPackages(a, b, top, old); continue; }
    let real = a;
    if (e.isSymbolicLink()) try { real = fs.realpathSync(a); } catch { continue; }
    const mine = path.relative(top, real), own = !mine.startsWith('..') && !/(^|\/)node_modules(\/|$)/.test(mine);
    if (!own || fs.existsSync(path.join(old, mine))) fs.symlinkSync(own ? path.join(old, mine) : real, b);
  }
}

/** Puts the files of this version into our folder. Gives back the folder. */
async function takeOut(root, version) {
  const home = path.join(ownFolder(root), 'before'), to = path.join(home, version.id.slice(0, 16)), done = to + '.done';
  if (fs.existsSync(done)) return to;
  fs.mkdirSync(to, { recursive: true, mode: 0o700 });
  await new Promise((ok, no) => {
    const from = spawn('git', ['-C', version.top, 'archive', '--format=tar', version.id], { env: QUIET, stdio: ['ignore', 'pipe', 'pipe'] }), tar = spawn('tar', ['-x', '-C', to], { stdio: ['pipe', 'ignore', 'pipe'] });
    let message = '', open = 2;
    const end = code => { if (code) message = message || 'unknown reason'; if (!--open) { if (message) no(new BuildError('The older version could not be taken out of git: ' + message.trim())); else ok(); } };
    for (const p of [from, tar]) { p.stderr.on('data', d => { message += d; }); p.on('error', e => { message += e.message; open = 1; end(1); }); p.on('close', end); }
    tar.stdin.on('error', () => {}); from.stdout.pipe(tar.stdin);
  });
  // Files that git ignores can be needed too, for example a config.h that was made by ./configure
  const others = new Map(), ofOthers = f => { const d = path.dirname(f); if (d === '.') return false; if (!others.has(d)) others.set(d, ofOthers(d) || fs.existsSync(path.join(version.top, d, 'pyvenv.cfg'))); return others.get(d); };       // a folder with a whole Python in it
  for (const f of git(version.top, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', '.', ...PACKAGES.map(d => `:(exclude,glob)**/${d}/**`)).stdout.toString().split('\0')) {
    const a = path.join(version.top, f), b = path.join(to, f);
    if (!f || ofOthers(f) || MADE_BY_A_BUILD.test(f) || fs.existsSync(b)) continue;
    const s = fs.lstatSync(a, { throwIfNoEntry: false });
    if (!s || !s.isFile() || s.size > 1 << 24 || isProgram(a)) continue;
    fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b);
  }
  for (const d of git(version.top, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory').stdout.toString().split('\0')) if (/(^|\/)node_modules\/$/.test(d) && !d.includes('.journey/')) linkPackages(path.join(version.top, d), path.join(to, d), version.top, to);
  fs.writeFileSync(done, version.title + '\n');
  for (const f of fs.readdirSync(home).filter(f => f.endsWith('.done')).map(f => path.join(home, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(3)) { fs.rmSync(f, { force: true }); fs.rmSync(f.slice(0, -5), { recursive: true, force: true }); }      // our own copies: keep three
  return to;
}

module.exports = { findVersion, takeOut, compareWith };
