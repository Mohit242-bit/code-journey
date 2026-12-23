// OUT "Rome"
const people = [
  { name: 'Tom', address: { city: 'Rome' } },
  { name: 'Ann', address: { city: 'Oslo' } },
];
function cityOf(person) {
  const place = person.adress; // CAUSE
  return place.city;
}
console.log(cityOf(people[0]));
