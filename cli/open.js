'use strict';
// cj open: shows the saved runs of this project in the browser.
const { spawn } = require('child_process');
const { BuildError } = require('../engine/build');
const { serve } = require('../viewer/server');
const { c } = require('./print');

async function open(words, root) {
  if (!root) throw new BuildError('There is no saved run here. First: cj run ./program');
  const { address } = await serve(root);
  console.log(`\n  ${c.bold('Code Journey')} is open at\n  ${c.blue(address)}\n\n  Only this computer can open it. Stop with Ctrl+C.\n`);
  if (!words.includes('--no-browser')) {
    const [tool, ...args] = process.platform === 'darwin' ? ['open'] : process.env.WSL_DISTRO_NAME ? ['wslview'] : ['xdg-open'], p = spawn(tool, [...args, address], { stdio: 'ignore', detached: true });
    p.on('error', () => console.log('  I could not start a browser. Please open the address yourself.'));
    p.unref();
  }
  return new Promise(ok => { process.on('SIGINT', () => { console.log(''); ok(0); process.exit(0); }); });
}
module.exports = { open };
