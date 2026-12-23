// OUT "120"
function factorial(n) {
  if (n === 1) return 1;
  return n * factorial(n - 1);
}
const size = 5;
const half = size / 2; // CAUSE
console.log(factorial(half) * 2);
