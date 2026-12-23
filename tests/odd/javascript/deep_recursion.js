const sum = n => (n === 0 ? 0 : n + sum(n - 1));
console.log(sum(6000));
function depth(node) { if (node === null) return 0; return 1 + depth(node.next); }
let head = null; for (let i = 0; i < 3000; i++) head = { i, next: head };
console.log(depth(head)); function ack(m, n) { return m === 0 ? n + 1 : n === 0 ? ack(m - 1, 1) : ack(m - 1, ack(m, n - 1)); } console.log(ack(2, 6));
