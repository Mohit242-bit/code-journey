// crash
class Counter {
  constructor() { this.n = 0; }
  add() { this.n++; return this.n; }
}
function run(f) { return f(); }
const c = new Counter();
run(c.add); // CAUSE
console.log(c.n);
