// OUT "7"
function longest(words) {
  let best = '';
  for (const word of words) {
    if (word.length > best.length) best = word;
  }
  if (best.length > 20) return best; // CAUSE
} // CAUSE
const word = longest(['tea', 'biscuit', 'milk']);
console.log(word.length);
