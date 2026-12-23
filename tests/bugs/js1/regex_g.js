// OUT "true true"
const digit = /\d/g; // CAUSE
const answers = ['a1', 'b2'].map(text => digit.test(text));
console.log(answers.join(' '));
