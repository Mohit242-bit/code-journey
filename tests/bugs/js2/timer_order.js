// OUT "ready: tea"
let stock = null;
function load() {
  setTimeout(() => { stock = { name: 'tea' }; }, 5);
}
load(); // CAUSE
console.log('ready: ' + stock.name);
