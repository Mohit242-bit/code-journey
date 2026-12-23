// OUT "Rex"
class Dog {
  constructor(name) {
    this.name = name;
  }
}
const make = name => Dog(name); // CAUSE
console.log(make('Rex').name);
