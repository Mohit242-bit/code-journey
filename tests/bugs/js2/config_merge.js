// OUT "20"
const normal = { size: 10, color: 'red' };
function merge(a, b) {
  return { ...b, ...a }; // CAUSE
}
const settings = merge(normal, { size: 20 });
console.log(settings.size);
