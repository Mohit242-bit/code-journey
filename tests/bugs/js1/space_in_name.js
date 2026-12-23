// IN "milk " OUT "2"
const prices = { tea: 3, milk: 2 };
const name = require('fs').readFileSync(0, 'utf8').split('\n')[0]; // CAUSE
const price = prices[name];
console.log(price.toString());
