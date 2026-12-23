function average(marks) {
  let total = 0;
  for (const mark of marks) {
    total += mark;
  }
  return total.toFixed(1);
}

const classes = { '1a': [2, 3, 1], '1b': ['4', 2] };
for (const [name, marks] of Object.entries(classes)) {
  console.log(name, average(marks));
}
