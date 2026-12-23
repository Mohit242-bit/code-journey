// OUT "12.5"
function parse(text) {
  return parseInt(text.replace('€', '').trim()); // CAUSE
}
const price = parse('€ 12.5');
console.log(price);
