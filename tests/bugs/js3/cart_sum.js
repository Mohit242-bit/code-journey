// OUT "30"
const cart = [{ name: 'tea', price: 10 }, { name: 'cup', price: '20' }]; // CAUSE
let sum = 0;
for (const item of cart) {
  sum += item.price;
}
console.log(sum);
