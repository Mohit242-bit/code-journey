// OUT "adult"
function groupOf(age) {
  if (age > 18) { // CAUSE
    return 'adult';
  }
  return 'child';
}
const tom = { name: 'Tom', age: 18 };
console.log(groupOf(tom.age));
