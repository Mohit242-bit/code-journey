// OUT "London"
const user = { name: 'Tom', home: { town: 'London' } };
const { home: { city } } = user; // CAUSE
console.log(city.toUpperCase().toLowerCase());
