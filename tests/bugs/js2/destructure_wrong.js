// OUT "3"
function load() {
  return { data: { items: [1, 2, 3] } };
}
const { items } = load(); // CAUSE
console.log(items.length);
