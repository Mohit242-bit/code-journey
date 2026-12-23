// OUT "0"
function average(numbers) {
  const sum = numbers.reduce((a, b) => a + b, 0);
  return sum / numbers.length;
}
const marks = { tom: [3, 5], ann: [] }; // CAUSE
const result = Object.values(marks).map(average);
console.log(result[1]);
