// OUT "1:tea 2:milk"
const names = ['tea', 'milk'];
const out = [];
for (const i in names) { // CAUSE
  const place = i + 1;
  out.push(place + ':' + names[i]);
}
console.log(out.join(' '));
