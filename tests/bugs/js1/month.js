// OUT "2024-3"
const day = new Date(Date.UTC(2024, 2, 15));
function monthOf(date) {
  const month = date.getUTCMonth(); // CAUSE
  return date.getUTCFullYear() + '-' + month;
}
console.log(monthOf(day));
