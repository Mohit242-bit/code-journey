'use strict';
// Three small tools of the Linux kernel, with bugs planted into them. We did not write these programs.
// They have their own licences (BSD and GPL), so they are NOT part of this project: they are only read
// from a folder with kernel sources or headers on this computer. Set KERNEL=/path to choose the folder.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { WRAPPER } = require('../../engine/build');

const FDT = ['fdt.c', 'fdt_ro.c', 'fdt_rw.c', 'fdt_sw.c', 'fdt_wip.c', 'fdt_strerror.c', 'fdt_empty_tree.c', 'fdt.h', 'libfdt.h', 'libfdt_env.h', 'libfdt_internal.h'];
// program -> its files in the folder scripts/ of the kernel. The first one is changed, if a case does not name another file.
const TREE = ['livetree.c', 'flattree.c', 'data.c', 'treesource.c', 'util.c', 'srcpos.c', 'fstree.c', 'dtc.h', 'srcpos.h', 'util.h', 'version_gen.h'];
const SOURCES = { unifdef: ['unifdef.c'], asn1: ['asn1_compiler.c'], kallsyms: ['kallsyms.c'], fixdep: ['basic/fixdep.c'], fdt: FDT.map(f => 'dtc/libfdt/' + f), tree: [...TREE.map(f => 'dtc/' + f), ...FDT.filter(f => f !== 'fdt_empty_tree.c').map(f => 'dtc/libfdt/' + f)] };
const OURS = { fdt: ['fdt-main.c'], tree: ['tree-main.c'] };                          // files that we wrote ourselves
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

const fileOf = c => (c.file ? SOURCES[c.program].find(f => path.basename(f) === c.file) : SOURCES[c.program][0]);

function findKernel() {                                        // the newest version that still has all the lines that we want to change
  const all = process.env.KERNEL ? [process.env.KERNEL] : fs.existsSync('/usr/src') ? fs.readdirSync('/usr/src').filter(f => f.startsWith('linux')).sort().reverse().map(f => '/usr/src/' + f) : [];
  return all.find(k => {
    if (!Object.values(SOURCES).flat().every(f => fs.existsSync(`${k}/scripts/${f}`))) return false;
    return cases.every(c => { const text = fs.readFileSync(`${k}/scripts/${fileOf(c)}`, 'utf8'); return c.edits.every(([old]) => text.includes(old)); });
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
  await Promise.all(Object.entries(SOURCES).map(([p, files]) => {
    const to = path.join(folder, p);
    fs.mkdirSync(to);
    for (const f of files) fs.copyFileSync(`${kernel}/scripts/${f}`, path.join(to, path.basename(f)));
    for (const f of OURS[p] || []) fs.copyFileSync(path.join(__dirname, f), path.join(to, f));
    return command('clang', ['-w', '-O0', '-I' + include, '-I' + to, ...cFiles(to), '-o', path.join(folder, 'plain-' + p)]);
  }));
  return { folder, include, kernel: path.basename(kernel) };
}

const cFiles = folder => fs.readdirSync(folder).filter(f => f.endsWith('.c')).map(f => path.join(folder, f));

/** One case: a folder with the changed program, its input files, and the number of the right line. */
async function setUp(c, base) {
  const work = path.join(base.folder, 'case', c.name), code = path.join(work, 'code'), file = path.join(code, path.basename(fileOf(c))), old = path.join(base.folder, c.program);
  fs.mkdirSync(work, { recursive: true });
  fs.cpSync(old, code, { recursive: true });
  const before = fs.readFileSync(file, 'utf8');
  let text = before;
  for (const [old, now] of c.edits) text = text.replace(old, () => now);
  fs.writeFileSync(file, text);
  for (const [name, f] of Object.entries(c.files)) fs.writeFileSync(path.join(work, name), typeof f === 'string' ? fs.readFileSync(path.join(__dirname, f)) : f.text);
  const lines = text.split('\n').map((l, i) => (c.right && l.includes(c.right) ? i + 1 : 0)).filter(Boolean), right = c.right ? lines.at(c.which > 0 ? c.which - 1 : c.which) : 0;
  const plain = path.join(base.folder, 'plain-' + c.program), expected = c.expected === 'plain' ? await command(plain, c.args, { cwd: work, must: false }) : c.expected === null ? undefined : c.expected;
  return { work, code, old, file, before, text, right, expected, plain };
}
const compile = (folder, to, include) => command(WRAPPER, ['-I' + include, '-I' + folder, '-o', to, ...cFiles(folder)]);

module.exports = { cases, prepare, setUp, compile, command };
