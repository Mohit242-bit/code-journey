// OUT "5"
const stock = { tea: 5, milk: 2 };
async function amountOf(name) {
  if (!(name in stock)) {
    throw new Error('we do not have ' + name);
  }
  return stock[name];
}
async function main() {
  const wanted = 'Tea'; // CAUSE
  const amount = await amountOf(wanted);
  console.log(amount);
}
main();
