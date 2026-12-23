// OUT "0.3"
const prices = [0.1, 0.2];
let sum = 0;
for (const p of prices) {
  sum += p; // CAUSE
}
console.log(sum);
