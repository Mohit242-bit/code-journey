// OUT "tea, milk"
const answer = '{"count": 2, "products": [{"name": "tea"}, {"name": "milk"}]}';
function namesOf(products) {
  return products.map(p => p.name).join(', ');
}
const data = JSON.parse(answer);
console.log(namesOf(data)); // CAUSE
