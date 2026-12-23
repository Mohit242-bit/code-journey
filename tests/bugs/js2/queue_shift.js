// OUT "a b c"
const queue = ['c', 'b', 'a'];
const out = [];
while (queue.length > 0) {
  out.push(queue.shift()); // CAUSE
}
console.log(out.join(' '));
