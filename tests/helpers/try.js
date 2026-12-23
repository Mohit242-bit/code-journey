'use strict';
// Helps the tests: writes a small program into a temporary folder and lets the tool follow it.
const fs = require('fs');
const os = require('os');
const path = require('path');

const folders = [];
process.on('exit', () => folders.forEach(f => fs.rmSync(f, { recursive: true, force: true })));
process.env.XDG_CONFIG_HOME = temporary();                     // tests never touch the settings of the user

function temporary() { const f = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-test-')); folders.push(f); return f; }
function write(files, folder = temporary()) {
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true }); fs.writeFileSync(path.join(folder, name), text); }
  return folder;
}
/** Runs one C file. Gives back everything that follow() gives back. */
async function tryC(text, options = {}) {
  const cwd = write({ 'main.c': text });
  return require('../../engine/session').follow({ targets: ['main.c'], cwd, input: '', seconds: 5, ...options });
}
/** The same for one C++ file. */
async function tryPlus(text, options = {}) {
  const cwd = write({ 'main.cpp': text });
  return require('../../engine/session').follow({ targets: ['main.cpp'], cwd, input: '', seconds: 10, ...options });
}
module.exports = { temporary, write, tryC, tryPlus };
