// OUT "0"
const orders = [{ price: 5, paid: true }, { price: 8, paid: true }];
const open = orders.filter(o => !o.paid); // CAUSE
const most = open.map(o => o.price).reduce((a, b) => (a > b ? a : b));
console.log(most);
