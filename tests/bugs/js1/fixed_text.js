// OUT "13.5"
function withTax(price) {
  const tax = (price * 0.35).toFixed(1); // CAUSE
  return price + tax;
}
console.log(withTax(10));
