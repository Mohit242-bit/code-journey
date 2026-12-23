'use strict';
// Three small tools of the Linux kernel, with bugs planted into them. We did not write these programs.
// They have their own licences (BSD and GPL), so they are NOT part of this project: they are only read
// from a folder with kernel sources or headers on this computer. Set KERNEL=/path to choose the folder.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { WRAPPER } = require('../../engine/build');

const SOURCES = { unifdef: 'unifdef.c', asn1: 'asn1_compiler.c', kallsyms: 'kallsyms.c' };
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

function findKernel() {                                        // the newest version that still has all the lines that we want to change
  const all = process.env.KERNEL ? [process.env.KERNEL] : fs.existsSync('/usr/src') ? fs.readdirSync('/usr/src').filter(f => f.startsWith('linux')).sort().reverse().map(f => '/usr/src/' + f) : [];
  return all.find(k => {
    if (!Object.values(SOURCES).every(f => fs.existsSync(`${k}/scripts/${f}`))) return false;
    const text = Object.fromEntries(Object.entries(SOURCES).map(([p, f]) => [p, fs.readFileSync(`${k}/scripts/${f}`, 'utf8')]));
    return cases.every(c => c.edits.every(([old]) => text[c.program].includes(old)));
  });
}
const command = (program, args, options = {}) => new Promise((ok, no) => execFile(program, args, { maxBuffer: 1 << 26, encoding: 'utf8', ...options }, (e, out, err) => (e && options.must !== false ? no(new Error(`${program}: ${String(err).slice(0, 300)}`)) : ok(out))));

/** Copies the programs into a temporary folder. Gives back null if they are not on this computer. */
async function prepare() {
  const kernel = findKernel();
  if (!kernel) return null;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-real-')), include = path.join(folder, 'inc');
  fs.mkdirSync(path.join(include, 'linux'), { recursive: true });
  for (const f of ['asn1.h', 'asn1_ber_bytecode.h']) fs.copyFileSync(`${kernel}/include/linux/${f}`, path.join(include, 'linux', f));
  if (fs.existsSync(`${kernel}/scripts/include/xalloc.h`)) fs.copyFileSync(`${kernel}/scripts/include/xalloc.h`, path.join(include, 'xalloc.h'));
  for (const f of Object.values(SOURCES)) fs.copyFileSync(`${kernel}/scripts/${f}`, path.join(folder, f));
  await Promise.all(Object.entries(SOURCES).map(([p, f]) => command('clang', ['-w', '-O0', '-I' + include, path.join(folder, f), '-o', path.join(folder, 'plain-' + p)])));
  return { folder, include, kernel: path.basename(kernel) };
}

/** One case: a folder with the changed program, its input files, and the number of the right line. */
async function setUp(c, base) {
  const work = path.join(base.folder, 'case', c.name), file = path.join(work, SOURCES[c.program]);
  fs.mkdirSync(work, { recursive: true });
  const before = fs.readFileSync(path.join(base.folder, SOURCES[c.program]), 'utf8');
  let text = before;
  for (const [old, now] of c.edits) text = text.replace(old, () => now);
  fs.writeFileSync(file, text);
  for (const [name, f] of Object.entries(c.files)) fs.writeFileSync(path.join(work, name), typeof f === 'string' ? fs.readFileSync(path.join(__dirname, f)) : f.text);
  const lines = text.split('\n').map((l, i) => (c.right && l.includes(c.right) ? i + 1 : 0)).filter(Boolean), right = c.right ? lines.at(c.which > 0 ? c.which - 1 : c.which) : 0;
  const plain = path.join(base.folder, 'plain-' + c.program), expected = c.expected === 'plain' ? await command(plain, c.args, { cwd: work, must: false }) : c.expected === null ? undefined : c.expected;
  return { work, file, before, text, right, expected, plain };
}
const compile = (file, to, include) => command(WRAPPER, ['-I' + include, '-o', to, file]);

module.exports = { cases, prepare, setUp, compile, command };
