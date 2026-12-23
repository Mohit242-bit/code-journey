// OUT "4"
const grid = [[1, 2, 3], [4, 5, 6]];
function at(x, y) {
  return grid[x][y]; // CAUSE
}
const width = 3;
let count = 0;
for (let y = 0; y < 2; y++) {
  for (let x = 0; x < width; x++) {
    if (at(x, y) > 2) count++;
  }
}
console.log(count);
