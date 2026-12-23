// OUT "19"
const items = [
  { name: 'milk', price: 2, amount: 3 },
  { name: 'bread', prize: 4, amount: 2 }, // CAUSE
  { name: 'tea', price: 5, amount: 1 },
];
function total(list) {
  let sum = 0;
  for (const item of list) {
    sum += item.price * item.amount;
  }
  return sum;
}
console.log(total(items));
