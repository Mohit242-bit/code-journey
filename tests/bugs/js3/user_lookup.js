// crash
const users = [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }];
function find(id) {
  return users.find(u => u.id === id);
}
function greet(id) {
  return 'Hi ' + find(id).name.toUpperCase();
}
console.log(greet(1));
console.log(greet('2')); // CAUSE
