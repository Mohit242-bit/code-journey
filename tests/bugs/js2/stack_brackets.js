// OUT "true"
const pairs = { ')': '(', ']': '[', '}': '(' }; // CAUSE
function fits(text) {
  const open = [];
  for (const sign of text) {
    if ('([{'.includes(sign)) open.push(sign);
    else if (open.pop() !== pairs[sign]) return false;
  }
  return open.length === 0;
}
console.log(fits('{[()]}'));
