// IN "4" OUT "7"
const lines = require('fs').readFileSync(0, 'utf8').split('\n');
const amount = lines[0]; // CAUSE
const extra = 3;
const all = amount + extra;
console.log(all);
