// OUT "12"
class Box {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
  area() {
    return this.width * this.height;
  }
}
const boxes = [new Box(2, 6), new Box(1, 1)];
const biggest = Math.max(...boxes.map(b => b.area)); // CAUSE
console.log(biggest);
