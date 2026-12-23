// OUT "/a/b"
function pathOf(node) {
  if (!node.parent) return '';
  return pathOf(node.parent) + '/' + node.name;
}
const root = { name: '', parent: null };
const a = { name: 'a', parent: root };
const b = { name: 'b', parent: root }; // CAUSE
void a;
console.log(pathOf(b));
