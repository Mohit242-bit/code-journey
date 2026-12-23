// OUT "open"
function stateOf(door) {
  if (door.locked = true) { // CAUSE
    return 'closed';
  }
  return 'open';
}
const door = { name: 'front', locked: false };
console.log(stateOf(door));
