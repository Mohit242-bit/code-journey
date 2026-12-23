const { price } = require('./prices');
class Shop { constructor(name) { this.name = name; } open() { return `${this.name} opens, tea ${price(1)}`; } }
module.exports = { name: 'the shop', Shop, prices: { tea: 1, milk: 2 } };
