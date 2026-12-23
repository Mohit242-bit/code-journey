'use strict';
/** Splits a line like a terminal does: ./bill 'white bread' 2  ->  ["./bill", "white bread", "2"] */
function splitWords(line) {
  const out = [];
  let now = null, quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = ''; else if (c === '\\' && quote === '"' && /["\\]/.test(line[i + 1] || '')) now += line[++i]; else now += c;
    } else if (c === '"' || c === "'") { quote = c; now = now || ''; } else if (c === '\\' && i + 1 < line.length) now = (now || '') + line[++i];
    else if (/\s/.test(c)) { if (now !== null) out.push(now); now = null; } else now = (now || '') + c;
  }
  if (now !== null) out.push(now);
  return out;
}
module.exports = { splitWords };
