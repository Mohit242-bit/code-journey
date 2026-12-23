// OUT "6"
const rows = [[1, 2], [3]];
let sum = 0;
for (const row of rows) {
  let sum = 0; // CAUSE
  for (const n of row) sum += n;
}
console.log(sum);
