'use strict';
// Starts a real VS Code with our extension and runs suite.js inside it. Its settings and extensions live in a temporary folder.
//   node tests/window/run.js [picture.png]      SHOW=1: with a window on the screen.  EXTENSION=folder: test an unpacked .vsix
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '../..'), work = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-window-')), project = path.join(work, 'shop'), result = path.join(work, 'result.txt'), port = 9300 + process.pid % 500;
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const binary = [process.env.VSCODE, '/snap/code/current/usr/share/code/code', '/usr/share/code/code'].find(f => f && fs.existsSync(f));
if (!binary) { console.log('VS Code was not found. Set VSCODE=/path/to/code'); process.exit(1); }
fs.mkdirSync(path.join(work, 'user/User'), { recursive: true }); fs.cpSync(path.join(__dirname, 'shop'), project, { recursive: true });
fs.writeFileSync(path.join(work, 'user/User/settings.json'), JSON.stringify({ 'security.workspace.trust.enabled': false, 'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'workbench.startupEditor': 'none', 'workbench.enableExperiments': false, 'chat.disableAIFeatures': true, 'git.enabled': false, 'window.commandCenter': false, 'workbench.tips.enabled': false }));

const env = { ...process.env, CJ_RESULT: result, XDG_CONFIG_HOME: path.join(work, 'config') };
for (const k of Object.keys(env)) if (/^(VSCODE_|ELECTRON_)/.test(k)) delete env[k];
const args = [project, `--extensionDevelopmentPath=${process.env.EXTENSION || root}`, `--extensionTestsPath=${path.join(__dirname, 'suite.js')}`, `--user-data-dir=${path.join(work, 'user')}`, `--extensions-dir=${path.join(work, 'ext')}`, '--disable-extensions', '--no-sandbox', '--disable-gpu', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--window-size=1500,900', `--remote-debugging-port=${port}`, ...(process.env.SHOW ? [] : ['--ozone-platform=headless'])];
const p = spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
const screen = connect();
screen.catch(() => {});
p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; });
const read = () => { try { return fs.readFileSync(result, 'utf8'); } catch { return ''; } }, limit = setTimeout(() => { console.log('It took too long.\n' + log.slice(-1500)); p.kill(); }, 85000);
const look = setInterval(async () => {
  if (!read().includes('ready for the picture')) return;
  clearInterval(look);
  if (process.argv[2]) await new Promise(ok => setTimeout(ok, 1500)).then(() => screen).then(w => w.picture(process.argv[2])).catch(e => console.log('no picture: ' + e.message));
  screen.then(w => w.close(), () => {});
  fs.writeFileSync(result + '.stop', '');
}, 200);
p.on('close', code => { clearTimeout(limit); clearInterval(look); const t = read().replace('ready for the picture\n', ''); console.log(t || log.slice(-2000)); process.exitCode = t && !t.includes('FAILED') && read().includes('ready') ? 0 : 1; void code; });

// Talks to the window over its debugging port (a very small WebSocket client): makes it big, and asks for a picture of it.
async function connect() {
  let page;
  for (const end = Date.now() + 20000; !page;) { try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch { /* not ready yet */ } if (Date.now() > end) throw new Error('no window'); if (!page) await new Promise(ok => setTimeout(ok, 100)); }
  const u = new URL(page.webSocketDebuggerUrl), waiting = new Map(), s = net.connect(u.port, u.hostname);
  let b = Buffer.alloc(0), open = false, text = '', last = 0;
  const ask = (method, params = {}) => new Promise((ok, no) => {
    const id = ++last, m = Buffer.from(JSON.stringify({ id, method, params })), mask = crypto.randomBytes(4), head = Buffer.alloc(4);
    waiting.set(id, { ok, no }); head[0] = 0x81; head[1] = 0xfe; head.writeUInt16BE(m.length, 2); s.write(Buffer.concat([head, mask, m.map((x, i) => x ^ mask[i % 4])]));
  });
  await new Promise((ok, no) => {
    s.on('error', no); s.on('connect', () => s.write(`GET ${u.pathname} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    s.on('data', d => {
      b = Buffer.concat([b, d]);
      if (!open) { const e = b.indexOf('\r\n\r\n'); if (e < 0) return; open = true; b = b.subarray(e + 4); ok(); }
      while (b.length > 1) {
        let n = b[1] & 127, at = 2;
        if (n === 126) { if (b.length < 4) return; n = b.readUInt16BE(2); at = 4; } else if (n === 127) { if (b.length < 10) return; n = Number(b.readBigUInt64BE(2)); at = 10; }
        if (b.length < at + n) return;
        text += b.toString('utf8', at, at + n); const end = b[0] & 128; b = b.subarray(at + n);
        if (end) { const x = JSON.parse(text), w = waiting.get(x.id); text = ''; if (w) { waiting.delete(x.id); if (x.error) w.no(new Error(x.error.message)); else w.ok(x.result); } }
      }
    });
  });
  await ask('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  return { async picture(file) { fs.writeFileSync(file, Buffer.from((await ask('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }, close() { s.destroy(); } };
}
