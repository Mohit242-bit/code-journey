// A price comes from the "server" as a text. "+" then puts texts together.
class Basket {
  constructor() { this.items = []; }
  add(name, price) { this.items.push({ name, price }); }
  total() {
    let sum = 0;
    for (const item of this.items) {
      sum += item.price;
    }
    return sum;
  }
}

async function load(name) {
  await new Promise(done => setTimeout(done, 5));
  return { tea: 2, cup: '4' }[name];
}

async function main() {
  const basket = new Basket();
  for (const name of ['tea', 'cup']) {
    basket.add(name, await load(name));
  }
  console.log(basket.total());
}
main();
