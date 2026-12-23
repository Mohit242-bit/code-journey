// OUT "milk bread tea "
const basket = [{ name: 'milk' }, { name: 'bread' }, { name: 'tea' }];
let text = '';
for (let i = 0; i <= basket.length; i++) { // CAUSE
  const item = basket[i];
  text += item.name + ' ';
}
console.log(text);
