// OUT "b"
function second(first, ...others) {
  return others[1]; // CAUSE
}
const letter = second('a', 'b');
console.log(letter.toString());
