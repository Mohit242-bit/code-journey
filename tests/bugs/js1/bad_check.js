// OUT "8"
function discount(price, percent) {
  return price - price * percent;
}
function check(price) {
  if (price < 0) throw new RangeError('a price can not be below 0: ' + price);
  return price;
}
const percent = 20; // CAUSE
console.log(check(discount(10, percent)));
