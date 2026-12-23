// OUT "1,5,10,40"
function best(list) {
  const copy = [...list];
  copy.sort(); // CAUSE
  return copy;
}
console.log(best([10, 5, 40, 1]).join());
