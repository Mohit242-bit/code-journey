// OUT "yes"
const wanted = { x: 1, y: 2 };
const points = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
const found = points.includes(wanted); // CAUSE
console.log(found ? 'yes' : 'no');
