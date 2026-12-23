// IN "3 x" OUT "3"
const words = require('fs').readFileSync(0, 'utf8').trim().split(' '); // CAUSE
const numbers = words.map(Number);
let sum = 0;
for (const n of numbers) sum += n;
console.log(sum);
