// OUT "3"
const words = ['tea', '', 'milk', 'bread'];
let i = 0;
let count = 0;
while (i < words.length) { // CAUSE
  if (words[i] === '') continue;
  count++;
  i++;
}
console.log(count);
