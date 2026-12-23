// OUT "Rex"
class Animal {
  constructor(name) {
    this.name = name;
  }
}
class Dog extends Animal {
  constructor(name) { // CAUSE
    this.legs = 4;
  }
}
const dog = new Dog('Rex');
console.log(dog.name);
