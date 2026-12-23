// OUT "6"
class Sum {
  constructor() {
    this.total = 0;
  }
  addAll(numbers) {
    numbers.forEach(function (n) { // CAUSE
      this.total += n;
    });
  }
}
const sum = new Sum();
sum.addAll([1, 2, 3]);
console.log(sum.total);
