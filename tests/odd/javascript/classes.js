class Animal {
  #secret = 1; static made = 0; legs = 4; ['com' + 'puted'] = 'c';
  static #hidden = 'h';
  static { Animal.ready = Animal.#hidden + Animal.made; }
  constructor(name) { this.name = name; Animal.made++; }
  get secret() { return this.#secret; }
  set secret(value) { if (value < 0) throw new RangeError('no'); this.#secret = value; }
  #whisper(word) { return `(${word})`; }
  say(word = 'hm') { return this.name + this.#whisper(word); }
  static is(x) { return #secret in x; }
  toString() { return `Animal ${this.name}`; }
  *[Symbol.iterator]() { yield this.name; yield this.legs; }
}
class Dog extends Animal {
  constructor(...all) { super(...all); this.tricks = new Set(); }
  say(word) { return super.say(word) + '!'; }
  get secret() { return super.secret * 10; }
  learn(...tricks) { for (const t of tricks) this.tricks.add(t); return this; }
}
const Mixed = Base => class extends Base { fly() { return `${this.name} flies`; } };
class Bird extends Mixed(Animal) { legs = 2; }
const rex = new Dog('Rex'), bird = new Bird('Tweety');
rex.secret = 4;
console.log(rex.say('wuff'), rex.say(), rex.secret, `${rex}`, [...rex], Animal.is(rex), Animal.is({}));
console.log(rex.learn('sit', 'roll', 'sit').tricks.size, bird.fly(), bird.legs, Animal.made, Animal.ready, rex);
try { new Animal('x').secret = -1; } catch (e) { console.log(e.name, e.message, e instanceof RangeError); }
console.log(bird instanceof Animal, Object.keys(bird), Dog.name, Bird.length, typeof Animal, new (class { x = 1; })().x);
const old = function Point(x) { this.x = x; };
old.prototype.twice = function () { return this.x * 2; };
console.log(new old(4).twice(), new old(4));
