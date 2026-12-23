'use strict';
// The small server of the browser page: only the right address gets an answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { tryC } = require('../helpers/try');
const { serve } = require('../../viewer/server');

const get = (address, options = {}, body) => new Promise((ok, no) => { const q = http.request(address, options, a => { let t = ''; a.on('data', d => { t += d; }); a.on('end', () => ok({ code: a.statusCode, text: t, head: a.headers })); }); q.on('error', no); q.end(body); });

test('the page, the questions, and who may ask', async () => {
  const r = await tryC('int main(void) {\n  int a = 1;\n  return a - 1;\n}\n', { deep: false }), s = await serve(r.project.root, 0);
  try {
    const page = await get(s.address);
    assert.equal(page.code, 200); assert.match(page.text, /Code Journey/); assert.match(page.head['content-security-policy'], /default-src 'none'/);
    for (const f of ['app.js', 'draw.js', 'dom.js', 'style.css']) assert.equal((await get(s.address + f)).code, 200, f);
    const ask = (x, head) => get(s.address + 'ask', { method: 'POST', headers: head }, JSON.stringify(x)), runs = JSON.parse((await ask({ question: 'runs' })).text);
    assert.equal(runs.length, 1);
    assert.equal(JSON.parse((await ask({ run: runs[0].id, question: 'start' })).text).card.status, 'ok');
    assert.equal((await ask({ run: '../../etc', question: 'start' })).code, 400);
    assert.equal((await ask({ run: runs[0].id, question: 'constructor' })).code, 400);
    assert.equal((await get(new URL('/', s.address).href)).code, 404);
    assert.equal((await get(new URL('/wrongkey/', s.address).href)).code, 404);
    assert.equal((await get(s.address + '../../package.json')).code, 404);
    assert.equal((await get(s.address, { headers: { host: 'evil.example' } })).code, 403);
    assert.equal((await ask({ question: 'runs' }, { origin: 'http://evil.example' })).code, 403);
  } finally { s.stop(); }
});
