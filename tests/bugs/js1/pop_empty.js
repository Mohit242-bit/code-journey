// OUT "14"
const stack = [];
function run(words) {
  for (const word of words) {
    if (word === '+' || word === '*') {
      const b = stack.pop();
      const a = stack.pop();
      stack.push(word === '+' ? a + b : a * b);
    } else stack.push(Number(word));
  }
  return stack.pop();
}
console.log(run(['3', '4', '*', '+', '2'])); // CAUSE
