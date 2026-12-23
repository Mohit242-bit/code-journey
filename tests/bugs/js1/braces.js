// OUT "2 4 6"
const numbers = [1, 2, 3];
const twice = numbers.map(n => { n * 2; }); // CAUSE
const text = twice.map(n => n.toString());
console.log(text.join(' '));
