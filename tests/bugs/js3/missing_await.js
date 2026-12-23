// OUT "total 7"
const load = async n => {
  await new Promise(ok => setTimeout(ok, 2));
  return n;
};
async function main() {
  const a = await load(3);
  const b = load(4); // CAUSE
  console.log('total ' + (a + b));
}
main();
