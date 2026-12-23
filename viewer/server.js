'use strict';
// A small server for the browser page. Only this computer can reach it (127.0.0.1), and only with the secret key in the address.
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { openRun, savedRuns } = require('../engine/session');
const { View } = require('../engine/view');

const FILES = { '': ['index.html', 'text/html'], 'style.css': ['style.css', 'text/css'], 'dom.js': ['dom.js', 'text/javascript'], 'draw.js': ['draw.js', 'text/javascript'], 'app.js': ['app.js', 'text/javascript'] };
const SAFE = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Opens saved runs and answers questions about them. The page and VS Code use this too. */
class Desk {
  constructor(root) { this.root = root; this.views = new Map(); }
  runs() { return savedRuns(this.root).map(f => { try { const a = JSON.parse(fs.readFileSync(path.join(f, 'run.json'), 'utf8')), c = JSON.parse(fs.readFileSync(path.join(f, 'card.json'), 'utf8')); return { id: path.basename(f), name: a.name, args: a.args, date: a.date, status: c.status, why: c.why || '' }; } catch { return null; } }).filter(Boolean); }
  view(id) {
    if (!/^[\w-]+$/.test(id)) throw new Error('unknown run');
    const folder = savedRuns(this.root).find(f => path.basename(f) === id);
    if (!folder) throw new Error('This run is not here any more.');
    if (this.views.has(id)) { const v = this.views.get(id); if (this.now !== id) { require('../engine/source').remember(v.run.sources); this.now = id; } return v; }
    if (this.views.size > 1) this.views.delete(this.views.keys().next().value);        // a big recording needs memory: keep only two
    const v = new View(openRun(folder));
    this.views.set(id, v); this.now = id;
    return v;
  }
  ask({ run, question, with: what }) { return question === 'runs' ? this.runs() : this.view(String(run)).ask(question, what || {}); }
}

/** @param {string} root  the project  @returns {Promise<{address: string, stop: () => void}>} */
function serve(root, port = 4747) {
  const key = crypto.randomBytes(18).toString('base64url'), desk = new Desk(root);
  const server = http.createServer((q, a) => {
    const end = (code, type, body) => { a.writeHead(code, { ...SAFE, 'Content-Type': type + '; charset=utf-8' }); a.end(body); };
    const { port: here } = server.address(), host = q.headers.host || '', parts = (q.url || '').split('?')[0].split('/');
    if (![`127.0.0.1:${here}`, `localhost:${here}`].includes(host)) return end(403, 'text/plain', 'Not allowed.');       // another web page cannot pretend to be us
    if (parts[1] !== key) return end(404, 'text/plain', 'Nothing here. Use the address that cj open shows.');
    const name = parts.slice(2).join('/');
    if (q.method === 'GET' && parts.length > 2 && Object.hasOwn(FILES, name)) return fs.readFile(path.join(__dirname, FILES[name][0]), (e, b) => (e ? end(500, 'text/plain', 'cannot read ' + name) : end(200, FILES[name][1], b)));
    if (q.method !== 'POST' || name !== 'ask') return end(404, 'text/plain', 'Nothing here.');
    if (q.headers.origin && q.headers.origin !== 'http://' + host) return end(403, 'text/plain', 'Not allowed.');
    let body = '';
    q.on('data', d => { body += d; if (body.length > 1e6) q.destroy(); });
    q.on('end', () => { try { end(200, 'application/json', JSON.stringify(desk.ask(JSON.parse(body)))); } catch (e) { end(400, 'application/json', JSON.stringify({ error: e.message })); } });
  });
  return new Promise((ok, no) => {                             // first the usual port, so the browser remembers your settings. If it is taken: any free one
    server.on('error', e => (e.code === 'EADDRINUSE' && port ? server.listen(port = 0, '127.0.0.1') : no(e)));
    server.on('listening', () => ok({ address: `http://127.0.0.1:${server.address().port}/${key}/`, stop: () => server.close() }));
    server.listen(port, '127.0.0.1');
  });
}

module.exports = { serve, Desk, SAFE };
