// IN "2" OUT "Ann"
const users = [{ id: 1, name: 'Tom' }, { id: 2, name: 'Ann' }];
const id = require('fs').readFileSync(0, 'utf8').trim(); // CAUSE
const user = users.find(u => u.id === id);
console.log(user.name);
