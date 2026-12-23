// OUT "3"
function make(values) {
  let head = null;
  for (const value of values.reverse()) {
    head = { value, next: head };
  }
  return head;
}
function last(node) {
  while (node.next.value !== 0) { // CAUSE
    node = node.next;
  }
  return node.value;
}
console.log(last(make([1, 2, 3])));
