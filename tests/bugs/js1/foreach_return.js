// OUT "milk"
function find(items, id) {
  items.forEach(item => { // CAUSE
    if (item.id === id) return item;
  });
}
const found = find([{ id: 1, name: 'tea' }, { id: 2, name: 'milk' }], 2);
console.log(found.name);
