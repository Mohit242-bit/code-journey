// OUT "4"
const tools = {
  twice(n) { return n * 2; },
};
function use(name, value) {
  const tool = tools[name];
  return tool(value);
}
const wanted = 'twise'; // CAUSE
console.log(use(wanted, 2));
