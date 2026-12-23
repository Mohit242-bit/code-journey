// OUT "0 1 2"
const buttons = [];
for (var i = 0; i < 3; i++) { // CAUSE
  buttons.push(function () {
    return i;
  });
}
const seen = buttons.map(press => press());
console.log(seen.join(' '));
