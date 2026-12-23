// OUT "3"
function search(list, wanted) {
  let low = 0;
  let high = list.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (list[middle] === wanted) return middle;
    if (list[middle] < wanted) low = middle; // CAUSE
    else high = middle - 1;
  }
  return -1;
}
console.log(search([1, 3, 5, 7], 7));
