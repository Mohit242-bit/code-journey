// OUT "[ [ 1, 0 ], [ 0, 0 ] ]"
const board = Array(2).fill([0, 0]); // CAUSE
function put(x, y, value) {
  board[y][x] = value;
}
put(0, 0, 1);
console.log(board);
