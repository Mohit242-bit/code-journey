// OUT "10"
function priceOf(size) {
  let price = 0;
  switch (size) {
    case 'small': price = 10; // CAUSE
    case 'big': price = 20;
  }
  return price;
}
console.log(priceOf('small'));
