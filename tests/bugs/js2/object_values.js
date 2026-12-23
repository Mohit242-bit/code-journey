// OUT "3"
const counts = { a: 1, b: 2 };
let sum = 0;
for (const value of counts) { // CAUSE
  sum += value;
}
console.log(sum);
