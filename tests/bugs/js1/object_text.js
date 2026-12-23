// OUT "Tom is 5"
const child = { name: 'Tom', age: { years: 5, months: 2 } };
function tell(person) {
  const age = person.age; // CAUSE
  return `${person.name} is ${age}`;
}
console.log(tell(child));
