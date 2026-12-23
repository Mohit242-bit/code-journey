// OUT "Rome"
const cities = new Map();
cities.set(1, 'Rome');
cities.set(2, 'Oslo');
const row = 'Tom;1'.split(';');
const key = row[1]; // CAUSE
const city = cities.get(key);
console.log(city.trim());
