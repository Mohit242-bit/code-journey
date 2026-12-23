// OUT "ok"
const limits = { memory: 50 }; // CAUSE
function check(used) {
  if (used > limits.memory) {
    console.error('too much memory: ' + used);
    process.exit(3);
  }
}
check(64);
console.log('ok');
