// OUT "2024-01-01"
function nextDay(day) {
  day.setUTCDate(day.getUTCDate() + 1); // CAUSE
  return day;
}
const start = new Date(Date.UTC(2024, 0, 1));
const end = nextDay(start);
console.log(start.toISOString().slice(0, 10));
void end;
