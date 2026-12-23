'use strict';
// Java programs must be compiled. We compile them two times: as they are, and with our notes in the text (recorder/java/Change.java).
// Everything goes into .journey/java. If no file was changed since the last time, we take what is there.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const HOME = path.resolve(__dirname, '../../recorder/java'), PARTS = ['Call.java', 'R.java', 'Change.java'];
const QUICK = ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto'], COMPILER = ['-m', 'jdk.compiler/com.sun.tools.javac.Main'];
const exists = f => fs.existsSync(f), text = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const hash = (...all) => crypto.createHash('sha1').update(all.join('\0')).digest('hex').slice(0, 16);
const jars = folder => { try { return fs.readdirSync(folder).filter(f => f.endsWith('.jar')).map(f => path.join(folder, f)); } catch { return []; } };

/** Which version, and does it have a compiler? Only a JDK has one, a JRE can only run programs */
const known = new Map();
function versionOf(program) {
  if (!known.has(program)) {
    const r = spawnSync(program, ['--list-modules'], { encoding: 'utf8', timeout: 10000 }), m = /^jdk\.compiler@(\d+[\d.]*)/m.exec(r.stdout || '');
    known.set(program, m ? m[1] : null);
  }
  return known.get(program);
}
function find() {
  const all = f => { try { return fs.readdirSync(f).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map(d => path.join(f, d, 'bin/java')); } catch { return []; } };
  const own = [process.env.CJ_JAVA_PROGRAM, process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin/java'), ...(process.env.PATH || '').split(':').map(d => path.join(d || '.', 'java')), path.join(os.homedir(), '.sdkman/candidates/java/current/bin/java'), ...all('/usr/lib/jvm')];
  for (const p of own) if (p && exists(p)) { const version = versionOf(p); if (version && Number(version.split('.')[0]) >= 17) return { program: p, version }; }
  return null;
}

/** Our own part in Java. It is compiled once for every version of Java, and kept in the folder for such things in the home of the user */
function recorder(tool) {
  const cache = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'code-journey'), name = `java-${tool.version}-${hash(...PARTS.map(f => text(path.join(HOME, f))))}`, folder = path.join(cache, name);
  if (exists(path.join(folder, '_cj_/Change.class'))) return folder;
  const work = `${folder}.${process.pid}`;
  fs.mkdirSync(work, { recursive: true });
  const r = spawnSync(tool.program, [...QUICK, ...COMPILER, '-nowarn', '-d', work, ...PARTS.map(f => path.join(HOME, f))], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) { fs.rmSync(work, { recursive: true, force: true }); throw new Error(`My part for Java could not be compiled with Java ${tool.version}: ${(r.stdout + r.stderr).split('\n')[0]}`); }
  try { fs.renameSync(work, folder); } catch { fs.rmSync(work, { recursive: true, force: true }); }       // somebody else was faster
  return folder;
}

/** The folder in which the packages begin: /shop/src/main/java for /shop/src/main/java/org/shop/Main.java */
function sourceOf(file) {
  const m = /^\s*package\s+([\w.]+)\s*;/m.exec(text(file).replace(/\/\*[^]*?\*\/|\/\/.*/g, '')), parts = m ? m[1].split('.') : [];
  let d = path.dirname(file);
  for (const p of parts.reverse()) { if (path.basename(d) !== p) return path.dirname(file); d = path.dirname(d); }
  return d;
}
/** Where are the other files of the project? */
function sourcesOf(file, root) {
  const first = sourceOf(file), out = [first], add = d => { if (exists(d) && !out.includes(d)) out.push(d); };
  if (/[\\/]src[\\/]test[\\/]java$/.test(first)) add(path.join(first, '../../main/java'));
  const look = (d, deep) => { add(path.join(d, 'src/main/java')); for (const e of within(path.join(d, 'target/generated-sources'))) add(e); for (const e of within(path.join(d, 'build/generated/sources'))) add(path.join(e, 'java/main'));       // the last ones: code that another tool wrote
    if (deep) for (const e of readFolders(d)) look(path.join(d, e), deep - 1); };
  const home = /^(.*)[\\/]src[\\/](?:main|test)[\\/]java$/.exec(first);
  if (home) look(home[1], 0);
  if (exists(path.join(root, 'pom.xml')) || exists(path.join(root, 'settings.gradle')) || exists(path.join(root, 'settings.gradle.kts')) || exists(path.join(root, 'build.gradle'))) look(root, 2);
  return out;
}
const within = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(d, e.name)); } catch { return []; } };
const readFolders = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() && !/^\.|^(node_modules|target|build|src|out|bin)$/.test(e.name)).map(e => e.name); } catch { return []; } };
/** Code of other people: journey.json can name it, else we look in the usual places */
function classPath(root, sources, settings) {
  const given = [].concat(settings.classpath || []).flatMap(p => String(p).split(':')).flatMap(p => { const f = path.resolve(root, p); return f.endsWith('*') ? jars(path.dirname(f)) : [f]; });
  const usual = ['lib', 'libs', 'target/dependency'].flatMap(d => jars(path.join(root, d))), beside = sources.map(s => path.join(s, '../resources')).filter(exists), own = (process.env.CLASSPATH || '').split(':').filter(Boolean).map(p => path.resolve(p));
  return [...new Set([...given, ...own, ...usual, ...beside, ...sources.filter(s => !/src[\\/](main|test)[\\/]java$/.test(s)), ...['target/classes', 'build/classes/java/main'].map(d => path.join(root, d)).filter(exists)])];
}

const stampOf = f => { try { const s = fs.statSync(f); return [f, s.size, s.mtimeMs]; } catch { return [f, -1, 0]; } };
const same = made => made.files.every(([f, size, time]) => { const now = stampOf(f); return now[1] === size && now[2] === time; });

/** Compiles the program. Gives null if everything is fine, or what is wrong: { file, line, message, code, text, output } */
async function prepare(project, home) {
  const file = project.files[0], own = path.join(home, 'java'), rec = recorder(project.tool), sources = sourcesOf(file, project.root), cp = classPath(project.root, sources, project.settings || {}), key = hash(file, rec, project.tool.program, ...sources, ...cp), note = path.join(own, `${key}.json`);
  fs.mkdirSync(own, { recursive: true, mode: 0o700 });
  let made = null;
  try { made = JSON.parse(fs.readFileSync(note, 'utf8')); } catch { /* the first time */ }
  if (!made || !exists(path.join(made.folder, 'java.info')) || !same(made)) {
    const old = made;
    const folder = path.join(own, `${key}-${Date.now().toString(36)}-${process.pid}`);
    let r = await change(project.tool, rec, folder, file, sources, cp, []);
    const beside = fs.readdirSync(path.dirname(file)).filter(f => f.endsWith('.java') && !/^(module|package)-info/.test(f)).map(f => path.join(path.dirname(file), f)).filter(f => f !== file);
    if (r.errors.some(e => /cant\.resolve|doesnt\.exist|not\.def/.test(e[3])) && beside.length && beside.length < 200) { const all = await change(project.tool, rec, folder, file, sources, cp, beside); if (!all.errors.length) r = all; }       // a class that stands in a file with another name
    if (r.errors.length || r.noMain || r.broken !== undefined) { fs.rmSync(folder, { recursive: true, force: true }); return wrong(r, file, project.root); }
    made = { folder, main: r.main, files: r.files.map(stampOf), lost: r.lost, own: r.files.length };
    fs.writeFileSync(note, JSON.stringify(made));
    if (old && old.folder.startsWith(own) && old.folder !== folder) setTimeout(() => fs.rmSync(old.folder, { recursive: true, force: true }), 0);
  }
  Object.assign(project, { made, recorder: rec, classPath: cp });
  return null;
}
function change(tool, rec, folder, file, sources, cp, others) {
  fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const p = spawn(tool.program, ['-Xss16m', '-XX:+UseSerialGC', '-cp', rec, '_cj_.Change', folder, file, sources.join(':'), cp.join(':'), ...others], { stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { if (said.length < 100000) said += d; });
  return new Promise((done, fail) => { p.on('error', fail); p.on('close', () => { try { done({ lost: [], said, ...JSON.parse(fs.readFileSync(path.join(folder, 'java.result'), 'utf8')) }); } catch { fail(new Error(`My part for Java stopped: ${said.split('\n').slice(0, 3).join(' ') || 'no message'}`)); } }); });
}
function wrong(r, file, root) {
  if (r.noMain) return { noMain: `${path.relative(root, file) || file} has no main function, so Java does not know where to begin.` };
  if (r.broken !== undefined) return { noMain: `My notes did not fit into this program: ${r.broken.split('\n')[0]}` };
  const first = r.errors[0], lines = text(first[0]).split('\n');
  return { file: first[0], line: first[1], code: first[3], message: first[4], text: lines[first[1] - 1] || '', output: r.errors.map(e => e[5]).join('\n') + `\n${r.errors.length} error${r.errors.length === 1 ? '' : 's'}\n` };
}

module.exports = { find, prepare, recorder };
