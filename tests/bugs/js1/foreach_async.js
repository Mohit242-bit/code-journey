// OUT "6"
const load = async n => n * 1;
async function main() {
  let sum = 0;
  [1, 2, 3].forEach(async n => { // CAUSE
    sum += await load(n);
  });
  console.log(sum);
}
main();
