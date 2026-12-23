// OUT "[] [1]"
const defaults = { items: [] };
function create() {
  return { ...defaults }; // CAUSE
}
const a = create();
const b = create();
b.items.push(1);
console.log(JSON.stringify(a.items), JSON.stringify(b.items));
