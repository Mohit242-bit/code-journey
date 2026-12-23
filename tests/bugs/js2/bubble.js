// OUT "1,2,5,9"
function sort(list) {
  const a = [...list];
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < a.length - i - 2; j++) { // CAUSE
      if (a[j] > a[j + 1]) [a[j], a[j + 1]] = [a[j + 1], a[j]];
    }
  }
  return a;
}
console.log(sort([5, 2, 9, 1]).join());
