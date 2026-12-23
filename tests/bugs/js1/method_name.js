// OUT "3"
class Basket {
  constructor() {
    this.items = [];
  }
  addItem(name) {
    this.items.push(name);
  }
}
const basket = new Basket();
for (const name of ['tea', 'milk', 'jam']) {
  basket.additem(name); // CAUSE
}
console.log(basket.items.length);
