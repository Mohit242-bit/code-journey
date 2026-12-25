'use strict';
// Runs inside VS Code: uses the extension like a person would, and checks what it shows.
const vscode = require('vscode');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

exports.run = async () => {
  const lines = [], check = async (name, f) => { try { await f(); lines.push('ok      ' + name); } catch (e) { lines.push('FAILED  ' + name + '\n        ' + String(e.message).split('\n').slice(0, 6).join('\n        ')); } fs.writeFileSync(process.env.CJ_RESULT, lines.join('\n') + '\n'); };
  const wait = async (f, ms = 20000) => { for (const end = Date.now() + ms; ;) { const x = await f(); if (x) return x; if (Date.now() > end) throw new Error('waited too long for: ' + f); await new Promise(ok => setTimeout(ok, 50)); } };
  const folder = vscode.workspace.workspaceFolders[0].uri.fsPath, api = await vscode.extensions.all.find(x => x.packageJSON.name === 'code-journey').activate(), j = api.journey, run = (c, ...a) => vscode.commands.executeCommand('codeJourney.' + c, ...a);
  const doc = await vscode.workspace.openTextDocument(path.join(folder, 'bill.c'));
  await vscode.window.showTextDocument(doc);

  await check('words of a command line', () => assert.deepEqual(api.splitWords(`./a 'white bread' "x \\" y" z\\ w ''`), ['./a', 'white bread', 'x " y', 'z w', '']));
  await check('a crash: the editor goes to the line where it stopped', async () => {
    await j.start({ line: 'bill.c milk butter', cwd: folder });
    assert.equal(j.info.card.status, 'crash'); assert.equal(j.step.line, 36); assert.equal(j.info.card.born.line, 30);
    assert.equal(vscode.window.activeTextEditor.document.uri.fsPath, doc.uri.fsPath);
  });
  await check('first only the answer, the rest on request', async () => {
    await wait(() => j.parts[0].view && j.seen.data === j.n); assert.equal(j.parts[1].view, null); assert.match(j.parts[0].view.webview.html, /<body [^>]*data-mode="all" data-part="data">/); assert.equal(j.tree.visible, false);
    await run('explore'); await wait(() => j.parts[1].view && j.tree.visible);
  });
  await check('both web views show the run and answer', async () => { await wait(() => j.parts.every(p => p.view)); await wait(() => j.seen.data === j.n && j.seen.story === j.n); });
  await check('step back, step on, rounds, error', async () => {
    const n = j.n; await run('back'); assert.equal(j.n, n - 1); await run('next'); assert.equal(j.n, n);
    await run('toStart'); assert.equal(j.step.line, 30);
    const inLoop = j.info.steps && (await j.ask('nearest', { name: 'bill.c', line: 26, n: 0 })).n; await run('go', inLoop); const round = j.step.loops[0].round; await run('nextRound'); assert.equal(j.step.loops[0].round, round + 1);
    await run('toError'); assert.equal(j.step.line, 36); await wait(() => j.seen.data === j.n && j.seen.story === j.n);
  });
  await check('round buttons above the loop line', async () => {
    await run('go', (await j.ask('nearest', { name: 'bill.c', line: 26, n: 0 })).n);
    const lens = await vscode.commands.executeCommand('vscode.executeCodeLensProvider', doc.uri, 20), mine = lens.filter(l => /Round|round/.test(l.command.title));
    assert.deepEqual(mine.map(l => l.command.title).slice(0, 1), ['‹ Round before']); assert.equal(mine.length, 3); assert.equal(mine[0].range.start.line, 24);
  });
  await check('the box at the mouse shows the value', async () => {
    await run('toError');
    const at = doc.lineAt(35).text.indexOf('it->'), hover = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(35, at)), text = hover.flatMap(h => h.contents.map(c => c.value)).join('\n');
    assert.match(text, /it = NULL/); assert.match(text, /Who set this\?/);
  });
  await check('the tree of calls', async () => {
    const roots = await j.path.getChildren(), kids = await j.path.getChildren(roots[0]);
    assert.equal(roots[0].fn, 'main'); assert.deepEqual(kids.map(k => k.fn + '(' + k.args + ')'), ['add("bread", 40)', 'add("milk", 28)', 'add("eggs", 72)', 'price_of("milk", 2)', 'price_of("butter", 2)']);
    assert.equal((await j.path.find(j.step.way)).fn, 'price_of');
  });
  await check('the answer above the line, and the way of the value', async () => {
    const lens = await vscode.commands.executeCommand('vscode.executeCodeLensProvider', doc.uri, 20), titles = lens.map(l => l.command.title);
    assert.ok(titles.includes('Show me how it happened') && titles.includes('Help me find the line'), titles.join());
    await run('tour'); await wait(() => j.step.line === 25); assert.equal(j.step.line, 25);
  });
  await check('compare two inputs: the other side opens too', async () => {
    await j.startCompare({ mode: 'inputs', targets: ['bill.c'], args: [], good: ['bread'], bad: ['butter'], cwd: folder });
    assert.equal(j.step.line, 26); assert.equal(j.info.compare.side, 1);
    const d = j.info.compare.list[j.info.compare.first]; await j.parts[0].hear({ other: { run: j.info.compare.runs[0], step: d.a.step } });
    assert.equal(j.info.compare.side, 0); assert.equal(j.step.line, 26); assert.equal(j.step.loops[0].round, 2);
  });
  await check('a healthy program', async () => { await j.start({ line: 'sort.c', cwd: folder }); assert.equal(j.info.card.status, 'ok'); assert.equal(j.n, 0); await run('go', 14); });
  await check('a program that cannot be built', async () => { await j.start({ line: 'broken.c', cwd: folder }); assert.deepEqual(await j.path.getChildren(), []); assert.equal(j.info.card.status, 'build_failed'); assert.equal(j.info.card.stopped.line, 3); });
  await check('Python: the button at the top, the way of the value, the mouse', async () => {
    const py = await vscode.workspace.openTextDocument(path.join(folder, 'school.py')); await vscode.window.showTextDocument(py);
    await j.run(py.uri); assert.equal(j.info.name, 'school.py'); assert.equal(j.info.card.status, 'crash'); assert.equal(j.step.line, 5); assert.equal(j.info.card.born.line, 8);
    const hover = await vscode.commands.executeCommand('vscode.executeHoverProvider', py.uri, new vscode.Position(4, 11)); assert.match(hover.flatMap(h => h.contents.map(c => c.value)).join('\n'), /total = 0/);
    const lens = await (async () => { await run('go', (await j.ask('nearest', { name: 'school.py', line: 4, n: 0 })).n); return vscode.commands.executeCommand('vscode.executeCodeLensProvider', py.uri, 20); })(); assert.ok(lens.some(l => /Next round/.test(l.command.title)));
    const roots = await j.path.getChildren(), kids = await j.path.getChildren(roots[0]); assert.deepEqual(kids.map(k => k.fn), ['average', 'average']);
    await vscode.window.showTextDocument(doc);
  });
  await check('This is wrong. Why? From the menu, at a value, and at a line that did not run', async () => {
    const py = await vscode.workspace.openTextDocument(path.join(folder, 'school.py')), e = await vscode.window.showTextDocument(py);
    await run('toError'); e.selection = new vscode.Selection(4, 11, 4, 11); j.seen.why = null; await run('why'); await wait(() => j.seen.why); assert.match(j.seen.why.title, /total = 0/, j.seen.why.title);
    const idle = (await j.ask('file', { name: 'school.py' })).idle; assert.ok(idle.length, 'every line ran');
    const hover = await vscode.commands.executeCommand('vscode.executeHoverProvider', py.uri, new vscode.Position(idle[0] - 1, 0)); assert.match(hover.flatMap(h => h.contents.map(c => c.value)).join(' '), /did not run/);
    j.seen.why = null; await run('why', { name: 'school.py', line: idle[0], n: j.n }); await wait(() => j.seen.why); assert.match(j.seen.why.title, new RegExp('^Line ' + idle[0] + ' did not run'));
    await vscode.window.showTextDocument(doc);
  });
  await check('JavaScript: the button at the top and the way of the value', async () => {
    const js = await vscode.workspace.openTextDocument(path.join(folder, 'school.js')); await vscode.window.showTextDocument(js);
    await j.run(js.uri); assert.equal(j.info.name, 'school.js'); assert.equal(j.info.card.status, 'crash', j.info.card.why); assert.equal(j.step.line, 6); assert.equal(j.info.card.born.line, 9);
    const roots = await j.path.getChildren(), kids = await j.path.getChildren(roots[0]); assert.deepEqual(kids.map(k => k.fn), ['average', 'average']);
    await vscode.window.showTextDocument(doc);
  });
  await check('Java: the button at the top and the way of the value', async () => {
    const java = await vscode.workspace.openTextDocument(path.join(folder, 'School.java')); await vscode.window.showTextDocument(java);
    await j.run(java.uri); assert.equal(j.info.name, 'School.java'); assert.equal(j.info.card.status, 'crash', j.info.card.why); assert.equal(j.step.line, 7); assert.equal(j.info.card.born.line, 13);
    const roots = await j.path.getChildren(), kids = await j.path.getChildren(roots[0]); assert.deepEqual(kids.map(k => k.fn), ['average', 'average']);
    await vscode.window.showTextDocument(doc);
  });
  await check('a changed file is not painted over', async () => {
    await j.start({ line: 'bill.c milk butter', cwd: folder });
    const e = new vscode.WorkspaceEdit(); e.insert(doc.uri, new vscode.Position(0, 0), '\n'); await vscode.workspace.applyEdit(e);
    assert.ok(j.changedFiles.has('bill.c')); await vscode.commands.executeCommand('undo'); await vscode.workspace.saveAll();
  });
  await j.start({ line: 'bill.c milk butter', cwd: folder });
  if (process.env.COMPARE) await j.startCompare({ mode: 'inputs', targets: ['bill.c'], args: [], good: ['bread'], bad: ['butter'], cwd: folder });
  if (process.env.LIGHT) { await vscode.workspace.getConfiguration('workbench').update('colorTheme', 'Default Light Modern', true); await j.start({ line: 'sort.c', cwd: folder }); await run('go', 20); }
  if (process.env.THEME) await vscode.workspace.getConfiguration('workbench').update('colorTheme', process.env.THEME, true);
  if (process.env.TOUR) { await run('tour'); await wait(() => j.step.line !== j.info.card.stopped.line); }
  if (process.env.CALM) { for (const c of ['closePanel', 'closeSidebar']) await vscode.commands.executeCommand('workbench.action.' + c); }
  await vscode.commands.executeCommand('notifications.clearAll');
  fs.appendFileSync(process.env.CJ_RESULT, 'ready for the picture\n');
  await wait(() => fs.existsSync(process.env.CJ_RESULT + '.stop'), 25000).catch(() => {});
};
