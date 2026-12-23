'use strict';
// A recording can hold passwords. Texts in variables with such names are never shown.
const ALWAYS = /(^|_|[a-z])(pass(word|wd|phrase)?|pwd|secret|credential|api_?key|private_?key|access_?key|auth_?token|access_?token)s?($|_|[A-Z0-9])/i;
const MAYBE = /(^|_|[a-z])(token|key)s?($|_|[A-Z0-9])/i;
let extra = [];

const useNames = names => { extra = (names || []).filter(n => !/^(password|token|secret|key)$/.test(n)).map(n => String(n).toLowerCase()); };

/** In many healthy programs "key" and "token" are ordinary words (a sort key, a word of a text).
 *  So these two are hidden only if the text looks like a secret: 12 or more letters and digits mixed. */
function isSecret(name, text) {
  const last = String(name).replace(/\[[^\]]*\]/g, '').split(/->|\./).pop() || '';
  if (ALWAYS.test(last) || extra.some(x => last.toLowerCase().includes(x))) return true;
  return MAYBE.test(last) && text.length >= 12 && /\d/.test(text) && /[A-Za-z]/.test(text) && !/\s/.test(text);
}
module.exports = { isSecret, useNames };
