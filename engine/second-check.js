'use strict';
// The second check: was every value set before it was used?
// It needs its own build (clang -fsanitize=memory) and its own run, because it cannot live together with the first check.
const { Elf } = require('./elf');
const { Dwarf } = require('./dwarf');
const { run } = require('./run');
const source = require('./source');

// These libraries are known to the check. With any other library it could be wrong, so then we do not use it.
const KNOWN = /^(libc|libm|libpthread|libdl|librt|libgcc_s|libresolv|ld-linux.*|libstdc\+\+)\.so/;

/** @returns {Promise<null | {used: Place, way: (Place & {kind: string})[], fine: boolean}>}  null: we could not check. fine: everything was set
 *  @typedef {{file: string, line: number}} Place */
async function secondCheck(program, o) {
  const elf = new Elf(program);
  if (!elf.needs().every(n => KNOWN.test(n))) return null;
  const r = await run({ ...o, program, folder: o.folder }), report = r.report;
  if (!report) return r.timedOut || r.waiting ? null : { fine: true, used: null, way: [] };
  if (!/use-of-uninitialized-value/.test(report)) return null;
  const dwarf = new Dwarf(elf), own = text => {
    for (const m of text.matchAll(/#\d+ 0x[0-9a-f]+\s+\((.*?)\+0x([0-9a-f]+)\)/g)) {
      const at = parseInt(m[2], 16), p = at < elf.end && !/\.so(\.|$)/.test(m[1]) ? dwarf.place(at) : null;
      if (p && p.line && !p.file.startsWith('/usr/') && source.line(p.file, p.line)) return { file: p.file, line: p.line };
    }
    return null;
  };
  const parts = report.split(/\n\s*\n/), used = own(parts[0]), way = [];
  if (!used) return null;
  for (const p of parts.slice(1)) {
    const at = own(p);
    if (!at) continue;
    if (/was created/.test(p)) way.push({ ...at, kind: 'never', name: (/allocation of '(?!retval)(\w+)/.exec(p) || [])[1] }); else if (/was stored/.test(p)) way.push({ ...at, kind: 'copied' });
  }
  return { fine: false, used, way };
}

module.exports = { secondCheck };
