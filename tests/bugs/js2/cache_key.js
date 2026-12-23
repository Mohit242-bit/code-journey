// OUT "9"
const cache = {};
function square(n, power) {
  const key = 'n' + n; // CAUSE
  if (cache[key] === undefined) cache[key] = n ** power;
  return cache[key];
}
square(3, 1);
console.log(square(3, 2));
