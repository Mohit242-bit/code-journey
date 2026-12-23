// OUT "30"
function area(width, height) {
  return width * height;
}
function priceOf(room) {
  const size = area(room.width); // CAUSE
  return size * 2;
}
console.log(priceOf({ width: 3, height: 5 }));
