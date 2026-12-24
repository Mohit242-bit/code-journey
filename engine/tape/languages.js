'use strict';
// The languages that are followed with a diary (see read.js). For each one: which files, how the program is started, and its words.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const RECORDER = path.resolve(__dirname, '../../recorder');
const exists = f => fs.existsSync(f);
const onPath = name => (process.env.PATH || '').split(':').map(d => path.join(d || '.', name)).find(exists) || null;
const versionOf = (program, pattern) => { const r = spawnSync(program, ['--version'], { encoding: 'utf8', timeout: 5000 }), m = pattern.exec(`${r.stdout || ''}${r.stderr || ''}`); return m ? m[1] : null; };

/** The folder of the project: the nearest one above the file that holds one of these names. Never the home folder itself. */
function rootOf(file, signs) {
  const own = path.dirname(file), home = os.homedir();
  for (let d = own; d !== path.dirname(d) && d !== home; d = path.dirname(d)) if (signs.some(s => exists(path.join(d, s)))) return d;
  return own;
}

const LANGUAGES = {
  python: {
    id: 'python', name: 'Python', steady: { PYTHONHASHSEED: process.env.PYTHONHASHSEED || '0' },       // else the order in a set is another one in every run
    files: /\.pyw?$/, starters: /^python(3(\.\d+)?)?$/,
    get words() { return require('./python').python; },
    signs: ['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'Pipfile', 'manage.py', '.git'],
    /** An older version of the project (in our folder `source`). "pip install -e ." puts a link to the new code into this Python: then we name the older folder first */
    older(project, top, source) {
      const list = f => { try { return fs.readdirSync(f); } catch { return []; } }, lib = path.join(path.dirname(path.dirname(project.tool.program)), 'lib'), out = new Set();
      for (const site of list(lib).filter(f => /^python3/.test(f)).map(f => path.join(lib, f, 'site-packages'))) for (const f of list(site).filter(f => /\.pth$|^__editable__.*\.py$/.test(f))) {
        for (const m of fs.readFileSync(path.join(site, f), 'utf8').matchAll(/\/[^'"\n:]+/g)) if (m[0] === top || m[0].startsWith(top + '/')) { const d = path.join(source, path.relative(top, m[0].trim())); out.add(f.endsWith('.py') ? path.dirname(d) : d); }
      }
      return out.size ? { PYTHONPATH: [...out, process.env.PYTHONPATH].filter(Boolean).join(':') } : {};
    },
    /** The Python of the project (its own folder .venv) comes first, then the one of the computer */
    find(root) {
      const own = [process.env.CJ_PYTHON, root && path.join(root, '.venv/bin/python'), root && path.join(root, 'venv/bin/python'), process.env.VIRTUAL_ENV && path.join(process.env.VIRTUAL_ENV, 'bin/python'), onPath('python3'), onPath('python')].filter(p => p && exists(p));
      for (const p of own) { const v = versionOf(p, /Python (\d+\.\d+(?:\.\d+)?)/); if (v && (Number(v.split('.')[0]) > 3 || (Number(v.split('.')[0]) === 3 && Number(v.split('.')[1]) >= 8))) return { program: p, version: v }; }
      return null;
    },
    /** python3 -m shop: the folder in which the user is comes first */
    project(file, root, targets, cwd, tool) {
      if (targets[0] === '-m') return { root: this.test(targets[1]) ? root : cwd, target: ['-m', targets[1]], shown: '-m ' + targets[1], tests: this.test(targets[1]) };
      // A file with tests only has functions. pytest or unittest must call them
      if (!/^test_.*\.py$|_test\.py$/.test(path.basename(file))) return {};
      const text = fs.readFileSync(file, 'utf8'), name = path.relative(root, file);
      if (/^if\s+__name__\s*==/m.test(text) && !/^if\s+__name__\s*==.*:\s*(#.*)?\n?\s*(unittest|pytest)\.main\(.*\)\s*$/m.test(text) || !/^\s*(async\s+)?def\s+test|^class\s+\w*Test/m.test(text)) return {};
      const kit = spawnSync(tool.program, ['-c', 'import importlib.util as u, sys; sys.exit(u.find_spec("pytest") is None)'], { timeout: 5000 }).status === 0 ? 'pytest' : /\bunittest\b/.test(text) ? 'unittest' : null;
      return kit ? { target: ['-m', kit, name], shown: `-m ${kit} ${name}`, tests: true, cwd: root } : {};
    },
    test: name => /^(pytest|unittest)$/.test(name),
    fileOf(targets, cwd) { if (targets[0] !== '-m') return null; if (this.test(targets[1])) return cwd; const f = path.join(cwd, ...String(targets[1] || '').split('.')); return [path.join(f, '__main__.py'), f + '.py'].find(exists) || f + '.py'; },
    tiny: ['try.py', 'total = 0\nfor i in [1, 2, 3]:\n    total += i\nprint(total)\n'],
    missing: 'I need Python 3.8 or newer, and I did not find it. On Ubuntu: sudo apt install python3',
    start(project, folder, args) { return { program: project.tool.program, args: [path.join(RECORDER, 'python/record.py'), folder, project.root, ...project.target, ...args] }; },
    normal(project, args) { return { program: project.tool.program, args: [...project.target, ...args], env: { PYTHONDONTWRITEBYTECODE: '1' } }; },
    /** Which tests are red? Runs them at normal speed and writes the answer into a file */
    look(project, args, file) { return { ...this.normal(project, args), args: [path.join(RECORDER, 'python/record.py'), '--first', file, ...project.target, ...args] }; },
  },
  javascript: {
    id: 'javascript', name: 'JavaScript', files: /\.[cm]?[jt]s$/, starters: /^node(js)?$/,
    get words() { return require('./javascript').javascript; },
    signs: ['package.json', '.git'],
    /** The Node.js of the terminal comes first. VS Code does not always know it, so we also look where nvm puts it */
    find(root, file) {
      const stores = [[path.join(process.env.NVM_DIR || path.join(os.homedir(), '.nvm'), 'versions/node'), 'bin/node'], [path.join(process.env.FNM_DIR || path.join(os.homedir(), '.local/share/fnm'), 'node-versions'), 'installation/bin/node'], [path.join(os.homedir(), '.volta/tools/image/node'), 'bin/node']];
      const others = stores.flatMap(([d, rest]) => (exists(d) ? fs.readdirSync(d).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map(v => path.join(d, v, rest)) : []));
      const own = [process.env.CJ_NODE, onPath('node'), onPath('nodejs'), !process.versions.electron && process.execPath, ...others].filter(p => p && exists(p));
      for (const p of own) { const v = versionOf(p, /^v(\d+\.\d+\.\d+)/m); if (v && fits(v, /\.[cm]?ts$/.test(file || ''))) return { program: p, version: v }; }
      return null;
    },
    tiny: ['try.js', 'let total = 0;\nfor (const i of [1, 2, 3]) {\n  total += i;\n}\nconsole.log(total);\n'],
    missing: 'I need Node.js 18 or newer, and I did not find it. You get it from nodejs.org',
    missingFor: file => (/\.[cm]?ts$/.test(file) ? 'For TypeScript I need Node.js 22.18 or newer (it can take the types out by itself), and I did not find it. You get it from nodejs.org' : null),
    start(project, folder, args) { return { program: project.tool.program, args: ['--expose-internals', '--no-memory-reducer', ...bigStack(), path.join(RECORDER, 'javascript/record.js'), folder, project.root, ...project.target, ...args] }; },
    normal(project, args) { return { program: project.tool.program, args: [...(/\.[cm]?ts$/.test(project.files[0]) ? ['--experimental-transform-types', '--no-warnings'] : []), ...project.target, ...args] }; },
  },
  java: {
    id: 'java', name: 'Java', files: /\.java$/, starters: /^java$/,
    get words() { return require('./java').java; },
    signs: ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', '.git'],
    find() { return require('./java-build').find(); },
    tiny: ['Try.java', 'public class Try {\n  public static void main(String[] args) {\n    int total = 0;\n    for (int i = 1; i <= 3; i++) {\n      total += i;\n    }\n    System.out.println(total);\n  }\n}\n'],
    missing: 'I need a JDK (the Java for programmers, with a compiler), version 17 or newer, and I did not find it. On Ubuntu: sudo apt install default-jdk',
    /** Java must be compiled first. home: the folder .journey of the project */
    prepare(project, home) { return require('./java-build').prepare(project, home); },
    start(project, folder, args) {
      const { made, recorder, classPath } = project;
      fs.copyFileSync(path.join(made.folder, 'run.sites'), path.join(folder, 'run.sites'));
      // A recorded call needs more room than a normal one
      return { program: project.tool.program, args: ['-XX:+UseSerialGC', '-Xshare:auto', '-Xss6m', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-cp', [path.join(made.folder, 'classes'), recorder, ...classPath].join(':'), made.main, ...args], gentle: true, env: { CJ_JAVA: folder, CJ_NOTES: path.join(made.folder, 'java.info') } };
    },
    normal(project, args) { return { program: project.tool.program, args: ['-cp', [path.join(project.made.folder, 'normal'), ...project.classPath].join(':'), project.made.main, ...args] }; },
  },
};

/** TypeScript: since these versions Node.js can start .ts files by itself */
const fits = (version, types) => { const [a, b] = version.split('.').map(Number); return types ? a >= 24 || (a === 23 && b >= 6) || (a === 22 && b >= 18) : a >= 18; };

/** A recorded call needs more room than a normal one. So functions that call themselves often get more, if the computer gives it to us */
function bigStack() {
  try { const m = /^Max stack size\s+(\S+)/m.exec(fs.readFileSync('/proc/self/limits', 'utf8')); return m && (m[1] === 'unlimited' || Number(m[1]) >= 8 << 20) ? ['--stack-size=3900'] : []; } catch { return []; }
}

/** Which language is this? By the ending of the file: "main.py" -> Python. "-m shop" is a module of Python */
const languageOf = targets => (targets[0] === '-m' ? LANGUAGES.python : Object.values(LANGUAGES).find(l => targets.some(t => l.files.test(t))) || null);
/** "python3 main.py 5" means the same as "main.py 5" */
const starterOf = word => Object.values(LANGUAGES).find(l => l.starters.test(path.basename(word || ''))) || null;
/** What a person types in the terminal -> what to start and what the program gets: python3 -m shop 5 -> { targets: ['-m', 'shop'], args: ['5'] } */
function targetOf(words) {
  if (/^(pytest|py\.test)$/.test(path.basename(words[0] || ''))) return { targets: ['-m', 'pytest'], args: words.slice(1) };
  const l = words.length > 1 ? starterOf(words[0]) || (words[0] === '-m' ? LANGUAGES.python : null) : null, rest = l && words[0] !== '-m' ? words.slice(1) : words;
  if (l) while (rest.length > 1 && /^-/.test(rest[0]) && rest[0] !== '-m' && rest[0] !== '--') rest.shift();       // python3 -u main.py
  if (l && l.id === 'python' && rest[0] === '-m') return { targets: rest.slice(0, 2), args: rest.slice(2) };
  const split = rest.indexOf('--');
  return split >= 0 ? { targets: rest.slice(0, split), args: rest.slice(split + 1) } : { targets: rest.slice(0, 1), args: rest.slice(1) };
}

module.exports = { LANGUAGES, languageOf, targetOf, rootOf, onPath, versionOf, RECORDER };
