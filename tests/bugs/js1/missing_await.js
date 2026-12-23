// OUT "HELLO TOM"
const wait = ms => new Promise(done => setTimeout(done, ms));
async function loadUser(id) {
  await wait(2);
  return { id, name: 'Tom' };
}
function greet(user) {
  return 'hello ' + user.name.toLowerCase();
}
async function main() {
  const user = loadUser(7); // CAUSE
  const text = greet(user);
  console.log(text.toUpperCase());
}
main();
