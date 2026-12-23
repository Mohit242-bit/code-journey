'use strict';
// Packs the extension into one file for VS Code: code-journey-0.1.0.vsix. (A .vsix is a zip file with a small list inside.)
//   node extension/pack.js [folder]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(__dirname, '..'), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const xml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** @param {{name: string, data: Buffer, mode?: number}[]} files */
function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), small = zlib.deflateRawSync(f.data, { level: 9 }), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(3 << 8 | 20, 4);                                // made on Linux: the "may be started" marks of the files are kept
    for (const [b, o] of [[head, 4], [entry, 6]]) { b.writeUInt16LE(20, o); b.writeUInt16LE(0x800, o + 2); b.writeUInt16LE(8, o + 4); b.writeUInt16LE(0x21, o + 8); b.writeUInt32LE(crc(f.data), o + 10); b.writeUInt32LE(small.length, o + 14); b.writeUInt32LE(f.data.length, o + 18); b.writeUInt16LE(name.length, o + 22); }
    entry.writeUInt32LE(((0o100000 | (f.mode || 0o644)) << 16) >>> 0, 38); entry.writeUInt32LE(at, 42);
    parts.push(head, name, small); list.push(entry, name); at += 30 + name.length + small.length;
  }
  const size = list.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

function collect() {
  const out = [], add = f => { const full = path.join(root, f), s = fs.statSync(full); if (s.isDirectory()) { for (const x of fs.readdirSync(full).sort()) add(path.join(f, x)); } else out.push({ name: 'extension/' + f, data: fs.readFileSync(full), mode: s.mode & 0o111 ? 0o755 : 0o644 }); };
  for (const f of [...pkg.files, 'package.json', 'LICENSE', 'README.md']) if (fs.existsSync(path.join(root, f))) add(f);
  return out;
}

function pack(folder = root) {
  const files = collect(), types = [...new Set(files.map(f => path.extname(f.name).slice(1)).filter(Boolean)), 'vsixmanifest'], bare = files.filter(f => !path.extname(f.name));
  const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(pkg.name)}" Version="${xml(pkg.version)}" Publisher="${xml(pkg.publisher)}"/>
    <DisplayName>${xml(pkg.displayName)}</DisplayName><Description xml:space="preserve">${xml(pkg.description)}</Description>
    <Tags>${xml(pkg.keywords.join(','))}</Tags><Categories>${xml(pkg.categories.join(','))}</Categories>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(pkg.engines.vscode)}"/><Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>${files.some(f => f.name === 'extension/README.md') ? '<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>' : ''}</Assets>
</PackageManifest>
`;
  const kinds = `<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${types.map(t => `<Default Extension="${xml(t)}" ContentType="${{ json: 'application/json', js: 'application/javascript', html: 'text/html', css: 'text/css', svg: 'image/svg+xml', md: 'text/markdown', vsixmanifest: 'text/xml' }[t] || 'text/plain'}"/>`).join('')}${bare.map(f => `<Override PartName="/${xml(f.name)}" ContentType="text/plain"/>`).join('')}</Types>\n`;
  const file = path.join(folder, `${pkg.name}-${pkg.version}.vsix`);
  fs.writeFileSync(file, zip([{ name: 'extension.vsixmanifest', data: Buffer.from(manifest) }, { name: '[Content_Types].xml', data: Buffer.from(kinds) }, ...files]));
  return file;
}
module.exports = { pack };
if (require.main === module) { const f = pack(process.argv[2] && path.resolve(process.argv[2])); console.log(`${f}  ${Math.round(fs.statSync(f).size / 1024)} KB`); }
