// OUT "10"
const read = id => Promise.resolve({ id, price: 5 });
function twice(id) {
  return read(id).then(item => {
    item.price * 2; // CAUSE
  });
}
twice(1).then(price => console.log(price.toString()));
