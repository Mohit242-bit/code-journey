// OUT "2"
const seen = new Set();
for (const word of ['tea', 'Tea', 'milk']) {
  seen.add(word); // CAUSE
}
console.log(seen.size);
