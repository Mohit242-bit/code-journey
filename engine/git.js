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
  for (const f of git(version.top, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard').stdout.toString().split('\0')) {
    const a = path.join(version.top, f), b = path.join(to, f);
    if (!f || /(^|\/)(\.journey|node_modules|\.git)(\/|$)/.test(f) || MADE_BY_A_BUILD.test(f) || fs.existsSync(b)) continue;
    const s = fs.lstatSync(a, { throwIfNoEntry: false });
    if (!s || !s.isFile() || s.size > 1 << 24 || isProgram(a)) continue;
    fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b);
  }
  fs.writeFileSync(done, version.title + '\n');
  for (const f of fs.readdirSync(home).filter(f => f.endsWith('.done')).map(f => path.join(home, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(3)) { fs.rmSync(f, { force: true }); fs.rmSync(f.slice(0, -5), { recursive: true, force: true }); }      // our own copies: keep three
  return to;
}

module.exports = { findVersion, takeOut };
