'use strict';
// VS Code: the code stays in the normal editor. We only add marks to it, a tree with all calls,
// the data on the right side, and the sentence with the time line at the bottom.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { splitWords } = require('../engine/command');
const { languageOf, targetOf } = require('../engine/tape/languages');

/** Can this file be started? In C and C++ it needs main(). In Python and the others every file can be started */
const KNOWN = ['c', 'cpp', 'python', 'javascript', 'typescript', 'java'];
// Is this typed command about the program in this file? "./bill butter" fits to every C file, "bill.c butter" only to bill.c
function fits(line, doc, folder) { const { targets } = targetOf(splitWords(line)), files = targets.filter(t => /\.\w+$/.test(t)); return files.length ? files.some(t => path.resolve(folder, t) === doc.uri.fsPath) : /^(c|cpp)$/.test(doc.languageId) === !languageOf(targets); }
function canStart(doc) { if (/^(c|cpp)$/.test(doc.languageId)) return /\bmain\s*\(/.test(doc.getText()); const l = languageOf([doc.uri.fsPath]); return !!l && (!l.canStart || l.canStart(doc.getText())); }

const VIEWER = path.join(__dirname, '../viewer');

// ---------------------------------------------------------------- the worker thread

class Engine {
  constructor(on) { this.on = on; this.open = new Map(); this.last = 0; }
  start() {
    if (this.worker) return;
    const clang = vscode.workspace.getConfiguration('codeJourney').get('clang');
    this.worker = new Worker(path.join(__dirname, 'worker.js'), { env: { ...process.env, ...(clang ? { CJ_CLANG: clang } : {}) }, resourceLimits: { maxOldGenerationSizeMb: 4096 } });
    this.worker.on('message', async m => {
      if (m.reply) return this.worker.postMessage({ reply: m.reply, answer: await this.on.allow(m.allow) });
      if (!m.id) return this.on.news(m);
      const w = this.open.get(m.id);
      this.open.delete(m.id);
      if (m.error) w.no(Object.assign(new Error(m.error), { details: m.details })); else w.ok(m.answer);
    });
    const broken = e => { for (const w of this.open.values()) w.no(e); this.open.clear(); this.worker = null; };
    this.worker.on('error', broken); this.worker.on('exit', () => broken(new Error('The worker stopped.')));
  }
  ask(what, data = {}) { this.start(); return new Promise((ok, no) => { const id = ++this.last; this.open.set(id, { ok, no }); this.worker.postMessage({ ...data, what, id }); }); }
  dispose() { if (this.worker) this.worker.terminate(); }
}

// ---------------------------------------------------------------- the two web views

class Part {
  constructor(name, journey) { this.name = name; this.journey = journey; this.view = null; }
  resolveWebviewView(view) {
    this.view = view;
    const w = view.webview, nonce = crypto.randomBytes(16).toString('base64url'), link = f => w.asWebviewUri(vscode.Uri.file(path.join(VIEWER, f))).toString();
    w.options = { enableScripts: true, localResourceRoots: [vscode.Uri.file(VIEWER)] };
    w.html = fs.readFileSync(path.join(VIEWER, 'index.html'), 'utf8')
      .replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}'">`)
      .replace('<html lang="en">', '<html lang="en" class="vscode">').replace(/<body [^>]*>/, `<body data-tab="data" data-mode="all" data-part="${this.name}">`)
      .replace(/<link rel="icon"[^>]*>/, '').replace('href="style.css"', `href="${link('style.css')}"`).replace(/<script src="([\w.]+)">/g, (_, f) => `<script nonce="${nonce}" src="${link(f)}">`);
    w.onDidReceiveMessage(m => this.hear(m));
    view.onDidDispose(() => { this.view = null; });
  }
  async hear(m) {
    const { journey } = this;
    if (m.ready) { if (journey.now) this.send({ open: journey.now.run, at: journey.n }); return; }
    if (m.shown !== undefined) { journey.seen[this.name] = m.shown; return; }
    if (m.asked) { journey.seen.why = m.asked; return; }
    if (m.other) return journey.open(journey.now.root, m.other.run, m.other.step);
    if (m.compare) return journey.compareBefore();
    if (m.explore) return journey.explore();
    if (m.moved) return journey.moved(m.moved, this);
    if (!m.id) return;
    try { this.send({ id: m.id, answer: m.question === 'runs' ? [] : await journey.ask(m.question, m.with, m.run) }); } catch (e) { this.send({ id: m.id, error: e.message }); }
  }
  send(m) { if (this.view) this.view.webview.postMessage(m); }
}

// ---------------------------------------------------------------- the tree with all calls

class Path {
  constructor(journey) { this.journey = journey; this.changed = new vscode.EventEmitter(); this.onDidChangeTreeData = this.changed.event; this.reset(); }
  reset() { this.calls = new Map(); this.groups = new Map(); this.changed.fire(undefined); }
  async getChildren(node) {
    const { journey } = this;
    if (!journey.now || !journey.info || !journey.info.steps) return [];
    if (node && node.group) return this.make(node.ids.slice(0, 2000), node, node.fn);
    const out = [];
    for (const g of await journey.ask('kids', { id: node ? node.id : -1 })) {
      if (g.count <= 3) { out.push(...await this.make(g.ids, node, g.fn)); continue; }
      const key = `${node ? node.id : -1}:${g.fn}`;
      if (!this.groups.has(key)) this.groups.set(key, { group: true, key, fn: g.fn, ids: g.ids, count: g.count, parent: node });
      out.push(this.groups.get(key));
    }
    return out;
  }
  async make(ids, parent) {
    const need = ids.filter(id => !this.calls.has(id));
    for (let i = 0; i < need.length; i += 300) for (const l of await this.journey.ask('labels', { ids: need.slice(i, i + 300) })) this.calls.set(l.id, { ...l, parent });
    return ids.map(id => this.calls.get(id)).filter(Boolean);
  }
  getParent(node) { return node.parent; }
  getTreeItem(x) {
    if (x.group) { const t = new vscode.TreeItem(x.fn, vscode.TreeItemCollapsibleState.Collapsed); t.id = 'g' + x.key; t.description = `${x.count} times`; return t; }
    const t = new vscode.TreeItem(x.fn, x.kids ? (x.parent ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded) : vscode.TreeItemCollapsibleState.None);
    t.id = `${this.journey.now.run}:${x.id}`;
    t.description = `${x.fn === 'main' ? '' : `(${x.args})`}${x.back ? ` → ${x.back}` : ''}`;
    t.tooltip = `${x.fn}(${x.args})${x.back ? ` gave back ${x.back}` : ''}`;
    if (x.stop) t.iconPath = new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground')); else if (x.born) t.iconPath = new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('editorWarning.foreground'));
    t.command = { command: 'codeJourney.go', title: 'Go there', arguments: [x.step] };
    return t;
  }
  // The node of a call: open the way from main() down to it.
  async find(way) {
    let node;
    for (const id of way) {
      if (id === null) return null;
      const kids = await this.getChildren(node);
      let next = kids.find(k => k.id === id);
      if (!next) { const g = kids.find(k => k.group && k.ids.includes(id)); if (!g) return null; next = (await this.getChildren(g)).find(k => k.id === id); if (!next) return null; }
      node = next;
    }
    return node;
  }
}

class Runs {
  constructor(journey) { this.journey = journey; this.changed = new vscode.EventEmitter(); this.onDidChangeTreeData = this.changed.event; }
  async getChildren(node) {
    const { journey } = this, root = journey.now ? journey.now.root : journey.lastRoot;
    if (node || !root) return [];
    return (await journey.engine.ask('ask', { root, question: 'runs' }).catch(() => [])).map(r => ({ ...r, root }));
  }
  getTreeItem(r) {
    const t = new vscode.TreeItem([r.name, ...r.args].join(' '));
    t.description = r.status === 'ok' ? 'no error' : r.why; t.tooltip = new Date(r.date).toLocaleString();
    t.iconPath = new vscode.ThemeIcon(r.status === 'ok' ? 'pass' : 'error');
    t.command = { command: 'codeJourney.openRun', title: 'Open', arguments: [r.root, r.id] };
    return t;
  }
}

// ---------------------------------------------------------------- the journey itself

class Journey {
  constructor(context) {
    this.context = context; this.now = null; this.n = 0; this.step = null; this.lastRoot = null; this.changedFiles = new Set(); this.seen = {};
    this.log = vscode.window.createOutputChannel('Code Journey');
    this.engine = new Engine({ allow: c => this.allow(c), news: m => this.news(m) });
    this.parts = [new Part('data', this), new Part('story', this)];
    this.path = new Path(this); this.runs = new Runs(this);
    this.tree = vscode.window.createTreeView('codeJourney.path', { treeDataProvider: this.path, showCollapseAll: true });
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50); this.status.command = 'codeJourney.find';
    const colour = (c, extra) => vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: new vscode.ThemeColor(c), ...extra }), lane = vscode.OverviewRulerLane;
    this.marks = {
      now: colour('editor.stackFrameHighlightBackground'),
      stop: colour('inputValidation.errorBackground', { overviewRulerColor: new vscode.ThemeColor('editorError.foreground'), overviewRulerLane: lane.Full }),
      born: colour('inputValidation.warningBackground', { overviewRulerColor: new vscode.ThemeColor('editorWarning.foreground'), overviewRulerLane: lane.Full }),
      note: vscode.window.createTextEditorDecorationType({ after: { margin: '0 0 0 2.5em' } }),
    };
    this.lenses = new vscode.EventEmitter(); this.onDidChangeCodeLenses = this.lenses.event;
    context.subscriptions.push(this.engine, this.log, this.tree, this.status, ...Object.values(this.marks));
  }
  ask(question, what, run) { if (!this.now) return Promise.reject(new Error('no run is open')); return this.engine.ask('ask', { root: this.now.root, run: run || this.now.run, question, with: what }); }

  // ---------------------------------------------------------------- running

  async allow(commands) { return (await vscode.window.showWarningMessage('journey.json wants to run these commands. Allow them for this project?', { modal: true, detail: commands.join('\n') }, 'Allow')) === 'Allow'; }
  news(m) { if (m.output !== undefined) this.log.append(m.output); if (m.state && this.progress) this.progress.report({ message: { build: 'building', run: 'running', tests: 'running the tests at normal speed', read: 'reading the recording', 'second check': 'checking for values that were never set' }[m.state] || m.state }); }

  /** What to run: the last command of this folder if it belongs to this file, or the file in the editor. */
  async run(uri) {
    const editor = vscode.window.activeTextEditor, doc = uri instanceof vscode.Uri ? await vscode.workspace.openTextDocument(uri) : editor && editor.document, folder = this.folderOf(doc), last = this.context.workspaceState.get('last');
    if (last && last.cwd === folder && (!doc || !canStart(doc) || last.file === doc.uri.fsPath || (!last.file && fits(last.line, doc, folder)))) return this.start(last);
    if (doc && canStart(doc)) {
      const dir = path.dirname(doc.uri.fsPath), managed = /^(c|cpp)$/.test(doc.languageId) && ['Makefile', 'makefile', 'GNUmakefile', 'CMakeLists.txt', 'journey.json'].some(f => fs.existsSync(path.join(dir, f)) || fs.existsSync(path.join(folder, f)));
      if (!managed) return this.start({ line: path.relative(folder, doc.uri.fsPath), cwd: folder, file: doc.uri.fsPath });
    }
    return this.runWith();
  }
  folderOf(doc) { const f = doc && vscode.workspace.getWorkspaceFolder(doc.uri); return f ? f.uri.fsPath : vscode.workspace.workspaceFolders ? vscode.workspace.workspaceFolders[0].uri.fsPath : doc ? path.dirname(doc.uri.fsPath) : process.cwd(); }
  async runWith() {
    const editor = vscode.window.activeTextEditor, cwd = this.folderOf(editor && editor.document), last = this.context.workspaceState.get('last');
    const line = await vscode.window.showInputBox({ title: 'Run with Journey', prompt: 'What do you type in the terminal to start it?', placeHolder: './bill butter      or      bill.c butter      or      python3 main.py butter', value: last ? last.line : editor && KNOWN.includes(editor.document.languageId) ? path.relative(cwd, editor.document.uri.fsPath) : './', ignoreFocusOut: true });
    if (line && line.trim()) return this.start({ line: line.trim(), cwd });
  }
  async start(what) {
    const { targets, args } = targetOf(splitWords(what.line));
    await this.context.workspaceState.update('last', what);
    const r = await this.work(`Journey: ${what.line}`, () => this.engine.ask('run', { targets, args, cwd: what.cwd, input: what.input, seconds: this.seconds() }));
    if (r && r.status === 'waits_for_input') this.askInput(what);
  }
  /** Does something in the worker, shows how far it is, and opens the run that comes back. */
  async work(title, job) {
    if (this.running) { vscode.window.showInformationMessage('A program is still running.'); return null; }
    if (!vscode.workspace.isTrusted) { vscode.window.showWarningMessage('Code Journey starts programs. So it only works in a folder that you trust.'); return null; }
    this.running = true;
    try {
      await vscode.workspace.saveAll(false);
      this.log.clear();
      const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (progress, cancel) => {
        this.progress = progress; cancel.onCancellationRequested(() => this.engine.ask('stop'));
        return job();
      });
      await this.open(r.root, r.run);
      return r;
    } catch (e) {
      if (e.details) this.log.append('\n' + e.details);
      vscode.window.showErrorMessage(`Code Journey: ${e.message}`, 'Show the output').then(x => { if (x) this.log.show(); });
      return null;
    } finally { this.running = false; this.progress = null; }
  }
  /** Compare: which two runs? */
  async compare() {
    const last = this.context.workspaceState.get('last');
    if (!last) { vscode.window.showInformationMessage('First run your program with Journey. Then I can compare that run.'); return; }
    const { targets, args } = targetOf(splitWords(last.line)), program = targets.join(' '), ways = [
      { label: '$(git-commit) With my last commit', description: last.line, detail: 'The same input. Did my last change break something?', mode: 'before', before: 'HEAD' },
      { label: '$(git-branch) With another version in git…', description: last.line, detail: 'For example HEAD~3, main or v1.0', mode: 'before' },
      { label: '$(check) With an input that works…', description: last.line, detail: 'The same program, two inputs. Where does it go another way?', mode: 'inputs' },
      { label: '$(history) With an older run…', detail: 'A saved run against a new one', mode: 'run' }];
    const way = await vscode.window.showQuickPick(ways, { title: 'Compare: where does the first difference begin?' });
    if (!way) return;
    const o = { mode: way.mode, targets, args, cwd: last.cwd, input: last.input, before: way.before };
    if (way.mode === 'before' && !o.before) { o.before = await vscode.window.showInputBox({ title: 'Which version?', value: 'HEAD~1', ignoreFocusOut: true }); if (!o.before) return; }
    if (way.mode === 'inputs') { const good = await vscode.window.showInputBox({ title: 'The words that work', prompt: `The words after ${program}. The other side is: ${args.join(' ') || 'nothing'}`, ignoreFocusOut: true }); if (good === undefined) return; Object.assign(o, { args: [], good: splitWords(good), bad: args }); }
    if (way.mode === 'run') {
      const root = this.now ? this.now.root : this.lastRoot, runs = root ? await this.engine.ask('ask', { root, question: 'runs' }) : [], x = await vscode.window.showQuickPick(runs.map(r => ({ label: [r.name, ...r.args].join(' '), description: r.status === 'ok' ? 'no error' : r.why, detail: new Date(r.date).toLocaleString(), folder: path.join(root, '.journey/runs', r.id) })), { title: 'Which run?' });
      if (!x) return;
      o.run = x.folder;
    }
    return this.startCompare(o);
  }
  /** The button in the card: did it work in the last commit? */
  compareBefore() { const b = this.info && this.info.card.before; if (b) return this.startCompare({ mode: 'before', before: b.name, targets: b.targets, args: b.args, cwd: b.cwd, input: (this.context.workspaceState.get('last') || {}).input }); }
  startCompare(o) { return this.work(`Compare: ${[...o.targets, ...o.args].join(' ')}`, () => this.engine.ask('compare', { ...o, seconds: this.seconds() })); }
  seconds() { return vscode.workspace.getConfiguration('codeJourney').get('seconds'); }

  async askInput(what) {
    if ((await vscode.window.showInformationMessage('The program waits for something that you type.', 'Type it now')) !== 'Type it now') return;
    const text = await vscode.window.showInputBox({ title: 'Input for the program', prompt: 'Write \\n for a new line.', ignoreFocusOut: true });
    if (text !== undefined) return this.start({ ...what, input: text.replace(/\\n/g, '\n') + '\n' });
  }

  // ---------------------------------------------------------------- opening a run

  async open(root, run, at = -1) {
    this.info = null; this.now = { root, run }; this.lastRoot = root; this.changedFiles.clear();
    const info = this.info = await this.ask('start');
    const flag = (k, v) => vscode.commands.executeCommand('setContext', 'codeJourney.' + k, v);
    await flag('open', info.steps > 0); await flag('failed', info.stop >= 0); await flag('canWhy', !!info.why);
    this.path.reset(); this.runs.changed.fire(undefined);
    const c = info.compare, d = c && c.list[c.first], x = d && (c.side ? d.b : d.a), first = at >= 0 ? at : x ? x.step : info.first;
    this.n = first; this.step = null;
    this.parts.forEach(p => p.send({ open: run, at: first }));
    for (const v of this.exploring ? ['path', 'data', 'story'] : ['data']) await vscode.commands.executeCommand(`codeJourney.${v}.focus`).then(undefined, () => {});
    if (info.steps) await this.go(first);
    else if (info.card.stopped) { await this.show(info.card.stopped.file, info.card.stopped.line, false); this.paint(); }
    this.status.text = info.steps ? '' : `$(error) ${info.card.why}`; this.status.show();
    if (info.steps) this.drawStatus();
  }
  /** First only the answer. All calls and the time line open when somebody wants them, and stay for the next runs of this window */
  async explore() {
    if (!this.info) return;
    this.exploring = true;
    for (const v of ['path', 'story']) await vscode.commands.executeCommand(`codeJourney.${v}.focus`).then(undefined, () => {});
    if (this.step) await this.arrive(this.step);
  }
  /** "Show me how it happened": from place to place, in the editor and in the view with the answer */
  async tour() { const part = await this.dataView(); part.send({ tour: true }); }
  async dataView() {
    const part = this.parts.find(p => p.name === 'data');
    await vscode.commands.executeCommand('codeJourney.data.focus').then(undefined, () => {});
    for (let k = 0; k < 100 && !(part.view && this.seen.data !== undefined); k++) await new Promise(ok => setTimeout(ok, 50));      // the view opens for the first time
    return part;
  }
  close() {
    this.now = null; this.info = null; this.step = null; this.status.hide();
    vscode.commands.executeCommand('setContext', 'codeJourney.open', false); vscode.commands.executeCommand('setContext', 'codeJourney.failed', false); vscode.commands.executeCommand('setContext', 'codeJourney.canWhy', false);
    this.path.reset(); this.paint();
  }

  // ---------------------------------------------------------------- moving

  async go(n) {
    if (!this.info || !this.info.steps) return;
    const step = await this.ask('step', { n: Math.max(0, Math.min(this.info.steps - 1, n)) });
    this.parts.forEach(p => p.send({ go: step.n }));
    await this.arrive(step);
  }
  // A web view moved: the other view, the editor and the tree follow.
  moved(step, from) {
    if (!this.info || (this.step && this.step.n === step.n)) return;
    this.parts.forEach(p => { if (p !== from) p.send({ go: step.n }); });
    return this.arrive(step);
  }
  async arrive(step) {
    this.step = step; this.n = step.n;
    this.drawStatus();
    await this.show(step.file, step.line, true);
    this.paint(); this.lenses.fire();
    if (this.tree.visible) { const node = await this.path.find(step.way).catch(() => null); if (node && this.step === step) this.tree.reveal(node, { select: true, focus: false }).then(undefined, () => {}); }
  }
  drawStatus() { this.status.text = `$(git-commit) Journey: step ${this.n + 1} of ${this.info.steps}`; this.status.show(); }
  full(name) { return path.isAbsolute(name) ? name : path.join(this.now.root, name); }
  async show(name, line, quiet) {
    const uri = vscode.Uri.file(this.full(name));
    if (!fs.existsSync(uri.fsPath)) return;
    const shown = vscode.window.visibleTextEditors.find(e => e.document.uri.fsPath === uri.fsPath), editor = await vscode.window.showTextDocument(uri, { viewColumn: shown ? shown.viewColumn : vscode.ViewColumn.Active, preserveFocus: quiet, preview: true });
    const range = new vscode.Range(line - 1, 0, line - 1, 0);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    await this.compare(editor.document, name);
  }
  // Did somebody change the file after the run? Then our line numbers may be wrong, and we do not draw on it.
  async compare(doc, name) {
    if (this.changedFiles.has(name)) return;
    const f = await this.ask('file', { name }).catch(() => null);
    if (!f || f.lines.join('\n') === doc.getText().replace(/\r\n/g, '\n')) return;
    this.changedFiles.add(name);
    vscode.window.showInformationMessage(`${path.basename(name)} was changed after this run.`, 'Run again').then(x => { if (x) this.start(this.context.workspaceState.get('last')); });
  }

  // ---------------------------------------------------------------- marks in the editor

  nameOf(doc) { return this.now && doc.uri.scheme === 'file' ? path.relative(this.now.root, doc.uri.fsPath) : null; }
  paint() {
    const { info, step } = this, notes = vscode.workspace.getConfiguration('codeJourney').get('notes');
    for (const e of vscode.window.visibleTextEditors) {
      const name = this.nameOf(e.document), at = { now: [], stop: [], born: [], note: [] }, c = info && info.card, same = p => p && (p.file === name || p.file === e.document.uri.fsPath);
      const line = l => (l >= 1 && l <= e.document.lineCount ? e.document.lineAt(l - 1).range : null);
      if (info && name && !this.changedFiles.has(name)) {
        const failed = c.status !== 'ok', stop = failed && same(c.stopped) ? c.stopped.line : 0, born = failed && same(c.born) && !(stop && c.born.line === stop) ? c.born.line : 0, here = step && step.file === name;
        if (here && step.line !== stop && step.line !== born) at.now.push(line(step.line));
        if (stop) at.stop.push(line(stop));
        if (born) at.born.push(line(born));
        const texts = new Map();
        if (here && notes) for (const [l, t] of Object.entries(step.notes)) texts.set(+l, { text: t.map(x => x.text + (x.answer === undefined ? '' : (x.text ? '  ' : '') + (x.answer ? 'yes' : 'no'))).join(', '), colour: +l === step.line ? 'editorInfo.foreground' : 'editorCodeLens.foreground' });
        if (born) texts.set(born, { text: '● ' + (texts.has(born) ? texts.get(born).text : 'look here first'), colour: 'editorWarning.foreground' });
        if (stop) texts.set(stop, { text: '✕ ' + c.why, colour: 'editorError.foreground' });
        for (const [l, t] of texts) if (line(l)) at.note.push({ range: line(l), renderOptions: { after: { contentText: t.text, color: new vscode.ThemeColor(t.colour) } } });
      }
      for (const k of Object.keys(at)) e.setDecorations(this.marks[k], at[k].filter(Boolean));
    }
  }
  provideCodeLenses(doc) {
    const name = this.nameOf(doc), { step, info } = this, out = [], stop = info && info.steps && info.stop >= 0 && info.card.status !== 'ok' ? info.card.stopped : null;
    if (stop && stop.file === name && stop.line <= doc.lineCount && !this.changedFiles.has(name)) {      // the answer stands where the developer looks: above the line
      const range = new vscode.Range(stop.line - 1, 0, stop.line - 1, 0);
      if (info.card.chain.length && !info.compare) out.push(new vscode.CodeLens(range, { title: 'Show me how it happened', command: 'codeJourney.tour' }));
      if (info.why) out.push(new vscode.CodeLens(range, { title: 'Help me find the line', command: 'codeJourney.why', arguments: [{}] }));
    }
    if (!step || step.file !== name || this.changedFiles.has(name)) return out;
    for (const l of step.loops) {
      if (l.file !== name || l.line > doc.lineCount) continue;
      const range = new vscode.Range(l.line - 1, 0, l.line - 1, 0), add = (title, n) => out.push(new vscode.CodeLens(range, { title, command: n === undefined ? '' : 'codeJourney.go', arguments: [n] }));
      add('‹ Round before', l.back); add(l.done ? `${l.count} rounds, done` : `Round ${l.round + 1}${l.cut ? '' : ` of ${l.count}`}`); add('Next round ›', l.next);
    }
    return out;
  }
  async variable(doc, position) {                              // the variable under the mouse, if it belongs to the function that we look at
    const { step } = this, name = this.nameOf(doc), word = doc.getWordRangeAtPosition(position, /[\p{L}_$][\p{L}\p{N}_$]*/u);
    if (!step || !word || step.file !== name) return null;
    if (!step.data) step.data = (await this.ask('step', { n: step.n })).data;
    for (const f of step.data.frames) if (!f.waiting) { const v = f.rows.find(r => r.name === doc.getText(word)); if (v) return { v, word }; }
    return null;
  }
  async provideHover(doc, position) {
    const x = await this.variable(doc, position), m = new vscode.MarkdownString(), link = from => `command:codeJourney.why?${encodeURIComponent(JSON.stringify([from]))}`;
    m.isTrusted = { enabledCommands: ['codeJourney.who', 'codeJourney.why'] };
    if (!x) {
      const name = this.nameOf(doc), line = position.line + 1;
      if (!name || !this.info || !this.info.why || this.changedFiles.has(name) || !this.info.files.some(f => f.name === name) || !(await this.ask('file', { name })).idle.includes(line)) return null;
      m.appendMarkdown(`This line did not run. [Why?](${link({ name, line, n: this.n })})`);
      return new vscode.Hover(m);
    }
    m.appendCodeblock(`${x.v.name}${x.v.kind === 'pointer' ? ' ' : ' = '}${x.v.text}`, doc.languageId);         // a code block: texts of the program can never become links
    m.appendMarkdown(`[Who set this?](command:codeJourney.who?${encodeURIComponent(JSON.stringify([{ name: x.v.name, addr: x.v.addr, size: x.v.size }]))})  at step ${this.n + 1}`);
    if (this.info.why) m.appendMarkdown(`\n\n[This value is wrong. Why?](${link({ addr: x.v.addr, n: this.n })})`);
    return new vscode.Hover(m, x.word);
  }

  // ---------------------------------------------------------------- questions

  async who(v) {
    if (!v || !v.addr) { const e = vscode.window.activeTextEditor, x = e && await this.variable(e.document, e.selection.active); if (!x) { vscode.window.showInformationMessage('Put the cursor on a variable of the function that is open now.'); return; } v = x.v; }
    const w = await this.ask('who', { addr: v.addr, size: v.size, n: this.n }), item = (s, icon) => ({ label: `$(${icon}) ${s.text}`, description: `${s.file}:${s.line}`, detail: s.why, step: s.step });
    const items = [...w.stops.map(s => item(s, s.made ? 'circle-filled' : 'arrow-up')), ...(w.parts.length ? [{ label: 'It was made from', kind: vscode.QuickPickItemKind.Separator }, ...w.parts.map(s => item(s, 'arrow-up'))] : [])];
    if (!items.length) { vscode.window.showInformationMessage(w.never ? `Nobody set ${v.name} yet.` : 'I lost the trail here. I do not know who set this.'); return; }
    const x = await vscode.window.showQuickPick(items, { title: `Who set ${v.name}?`, matchOnDetail: true });
    if (x && x.step >= 0) await this.go(x.step);
  }
  /** "This is wrong. Why?" The questions are in the web view with the data. from: see whyFrom in engine/tape/view.js. Without it: the variable or the line where the cursor stands */
  async why(from) {
    if (!this.info || !this.info.why) { vscode.window.showInformationMessage(this.info ? 'The last run has no steps, so there is nothing to ask about.' : 'There is no run yet. First: Run with Journey.'); return; }
    if (!from) {
      const e = vscode.window.activeTextEditor, name = e && this.nameOf(e.document), x = e && await this.variable(e.document, e.selection.active);
      from = x ? { addr: x.v.addr, bytes: x.v.size, n: this.n } : name && this.info.files.some(f => f.name === name) && !this.changedFiles.has(name) ? { name, line: e.selection.active.line + 1, n: this.n } : {};
    }
    (await this.dataView()).send({ why: from });
  }
  async find() {
    const q = vscode.window.createQuickPick();
    let last = '';
    q.placeholder = 'A function, a value like 42, or some text'; q.matchOnDescription = q.matchOnDetail = true;
    q.onDidChangeValue(async text => {
      last = text; q.busy = true;
      const groups = text.trim() ? await this.ask('find', { text }).catch(() => []) : [];
      if (text !== last) return;
      q.items = groups.flatMap(g => [{ label: g.title, kind: vscode.QuickPickItemKind.Separator }, ...g.items.map(x => ({ label: x.text, description: `${x.place}  ${x.note}`, alwaysShow: true, step: x.step }))]); q.busy = false;
    });
    q.onDidAccept(() => { const x = q.selectedItems[0]; q.hide(); if (x && x.step >= 0) this.go(x.step); });
    q.onDidHide(() => q.dispose()); q.show();
  }
  async browser() {
    const root = this.now ? this.now.root : this.lastRoot;
    if (!root) { vscode.window.showInformationMessage('There is no run yet. First: Run with Journey.'); return; }
    await vscode.env.openExternal(vscode.Uri.parse(await this.engine.ask('page', { root })));
  }
  round(d) { const l = this.step && this.step.loops[0]; if (l) return this.go(d > 0 ? l.next : l.back); }
}

function activate(context) {
  const j = new Journey(context), c = KNOWN.map(language => ({ language, scheme: 'file' })), on = (name, f) => context.subscriptions.push(vscode.commands.registerCommand('codeJourney.' + name, (...a) => Promise.resolve(f(...a)).catch(e => { vscode.window.showErrorMessage(`Code Journey: ${e.message}`); })));
  on('run', uri => j.run(uri)); on('runWith', () => j.runWith()); on('compare', () => j.compare()); on('openRun', (root, run) => j.open(root, run)); on('close', () => j.close());
  on('go', n => j.go(n)); on('next', () => j.go(j.n + 1)); on('back', () => j.go(j.n - 1)); on('nextRound', () => j.round(1)); on('backRound', () => j.round(-1));
  on('toError', () => j.info && j.info.stop >= 0 && j.go(j.info.stop)); on('toStart', () => j.info && j.info.born >= 0 && j.go(j.info.born));
  on('who', v => j.who(v)); on('why', from => j.why(from && !from.fsPath && !from.scheme ? from : undefined)); on('find', () => j.find()); on('explore', () => j.explore()); on('tour', () => j.tour()); on('browser', () => j.browser());
  context.subscriptions.push(
    ...j.parts.map(p => vscode.window.registerWebviewViewProvider('codeJourney.' + p.name, p, { webviewOptions: { retainContextWhenHidden: true } })),
    vscode.window.registerTreeDataProvider('codeJourney.runs', j.runs), vscode.languages.registerCodeLensProvider(c, j), vscode.languages.registerHoverProvider(c, j),
    vscode.window.onDidChangeVisibleTextEditors(() => j.paint()), vscode.workspace.onDidChangeTextDocument(e => { const n = j.nameOf(e.document); if (j.info && n && e.contentChanges.length && !j.changedFiles.has(n) && j.info.files.some(f => f.name === n)) { j.changedFiles.add(n); j.paint(); j.lenses.fire(); } }));
  return { journey: j, splitWords };                           // for our own tests
}
module.exports = { activate, deactivate() {}, splitWords };
