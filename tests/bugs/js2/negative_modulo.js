// OUT "Sa"
const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
function dayBefore(day) {
  const at = (day - 1) % 7; // CAUSE
  return days[at];
}
console.log(dayBefore(0).trim());
