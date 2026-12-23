// OUT "42"
function numberOf(text) {
  const match = /id-(\d+)/.exec(text);
  return match[1];
}
const lines = ['id-42', 'id 43']; // CAUSE
const all = lines.map(numberOf);
console.log(all[0]);
