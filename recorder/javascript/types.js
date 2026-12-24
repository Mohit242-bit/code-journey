'use strict';
// TypeScript: Node.js can take types out, because they do nothing when the program runs. Two things are more than types:
//   enum Color { Red, Green }              makes an object
//   constructor(private size: number) {}   puts the value into the object
// Here both become normal JavaScript. All letters around them stay at their place, and we write down where something was added.
const MARKS = new Set(['public', 'private', 'protected', 'readonly', 'override']);

/** @returns {{text: string, added: {at: number, size: number, from: number, to: number, quiet: boolean}[]}}  at, size: the new letters. from, to: the letters that the person wrote for it. quiet: no step of the program */
function moreThanTypes(acorn, text) {
  if (!/\benum\b|\bconstructor\s*\(/.test(text)) return { text, added: [] };
  let all;
  try { all = [...acorn.tokenizer(text, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true })]; } catch { return { text, added: [] }; }
  const word = i => (all[i] ? text.slice(all[i].start, all[i].end) : ''), blank = [], put = [];
  /** The bracket that closes the bracket i */
  const close = i => { let deep = 0; for (; i < all.length; i++) { const w = all[i].type.label; if (w === '(' || w === '{' || w === '[' || w === '${') deep++; else if ((w === ')' || w === '}' || w === ']') && !--deep) return i; } return -1; };
  for (let i = 0; i < all.length; i++) {
    if (word(i) === 'enum' && all[i + 1] && all[i + 1].type.label === 'name' && word(i + 2) === '{' && word(i - 1) !== '.') {
      const first = word(i - 1) === 'const' ? i - 1 : i, end = close(i + 2), name = word(i + 1);
      if (end < 0 || word(first - 1) === 'declare') continue;
      blank.push([all[first].start, all[end].end]); put.push({ at: all[end].end, code: enumOf(name, i + 3, end), from: all[first].start, to: all[end].end, quiet: true });
      i = end;
    } else if (word(i) === 'constructor' && word(i + 1) === '(' && word(i - 1) !== '.') {
      const end = close(i + 1), names = [];
      if (end < 0) continue;
      for (let k = i + 2, begin = true; k < end; k++) {
        if (begin && MARKS.has(word(k)) && all[k + 1].type.label === 'name') {
          const from = k;
          while (MARKS.has(word(k)) && all[k + 1].type.label === 'name') { blank.push([all[k].start, all[k].end]); k++; }
          let to = k; while (to + 1 < end && !(word(to + 1) === ',' && level(k, to + 1) === 0)) to++;
          names.push({ name: word(k), from: all[from].start, to: all[to].end });
        }
        begin = word(k) === ',' && level(i + 2, k) === 0;
      }
      if (!names.length || word(end + 1) !== '{') continue;
      const last = close(end + 1); let after = end + 1;        // behind super(…), because before that there is no "this"
      for (let k = end + 2; k < last; k++) if (word(k) === 'super' && word(k + 1) === '(') { after = close(k + 1); if (word(after + 1) === ';') after++; break; }
      for (const n of names) put.push({ at: all[after].end, code: `;this.${n.name}=${n.name};`, from: n.from, to: n.to, quiet: false });
    }
  }
  function level(a, b) { let deep = 0; for (let k = a; k < b; k++) { const w = all[k].type.label; if (/^(\(|\{|\[|\$\{|<)$/.test(w) || word(k) === '<') deep++; else if (/^(\)|\}|\])$/.test(w)) deep--; else if (/^>+$/.test(word(k))) deep -= word(k).length; } return deep; }
  function enumOf(name, a, b) {
    const known = new Set(); let out = `var ${name};(function(E){let v=-1;`;
    for (let k = a; k < b; k++) {
      const key = all[k].type.label === 'string' ? all[k].value : word(k), init = [];
      if (word(k + 1) === '=') { k += 2; for (const from = k; k < b && !(word(k) === ',' && level(from, k) === 0); k++) init.push(all[k].type.label === 'name' && known.has(word(k)) && word(k - 1) !== '.' ? `E[${JSON.stringify(word(k))}]` : word(k)); } else k++;
      out += `v=${init.length ? `(${init.join(' ')})` : 'v+1'};E[${JSON.stringify(key)}]=v;if(typeof v!=="string")E[v]=${JSON.stringify(key)};`;
      known.add(key);
    }
    return `${out}})(${name}||(${name}={}));`;
  }
  if (!blank.length && !put.length) return { text, added: [] };
  for (const [a, b] of blank) text = text.slice(0, a) + text.slice(a, b).replace(/[^\n\r]/g, ' ') + text.slice(b);
  const added = []; let grown = 0;
  for (const p of put.map((p, i) => ({ ...p, i })).sort((x, y) => x.at - y.at || x.i - y.i)) { const at = p.at + grown; text = text.slice(0, at) + p.code + text.slice(at); added.push({ at, size: p.code.length, from: p.from, to: p.to, quiet: p.quiet }); grown += p.code.length; }
  return { text, added };
}

module.exports = { moreThanTypes };
