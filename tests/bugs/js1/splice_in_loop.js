// OUT "1,3,5"
const numbers = [1, 2, 4, 3, 5];
numbers.forEach((n, i) => {
  if (n % 2 === 0) numbers.splice(i, 1); // CAUSE
});
console.log(numbers.join());
