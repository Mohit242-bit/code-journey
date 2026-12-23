// OUT "Total: 12.5"
const rows = 'tea,2.5\nmilk,10'.split('\n');
function parse(row) {
  const [name, price] = row.split(',');
  return { name, price }; // CAUSE
}
let total = 0;
for (const row of rows) {
  const item = parse(row);
  total += item.price;
}
console.log('Total: ' + total);
