// OUT "[1,2,3,4,5]"
const range = (a, b) => {
  const out = [];
  for (let i = a; i < b; i++) { // CAUSE
    out.push(i);
  }
  return out;
};
console.log(JSON.stringify(range(1, 5)));
