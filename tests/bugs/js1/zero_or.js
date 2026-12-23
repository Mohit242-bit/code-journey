// OUT "0"
function volumeOf(settings) {
  const volume = settings.volume || 50; // CAUSE
  return volume;
}
const mine = { volume: 0, name: 'night' };
console.log(volumeOf(mine));
