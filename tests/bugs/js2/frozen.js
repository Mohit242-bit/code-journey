// OUT "5"
'use strict';
const limits = Object.freeze({ min: 1, max: 3 }); // CAUSE
function raise(object, amount) {
  object.max += amount;
  return object.max;
}
console.log(raise(limits, 2));
