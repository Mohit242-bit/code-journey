// OUT "1"
class Counter {
  constructor() {
    this.count = 0;
  }
  up() {
    this.count += 1;
    return this.count;
  }
}
const counter = new Counter();
const press = counter.up; // CAUSE
console.log(press());
