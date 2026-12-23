// OUT "1"
const start = { name: 'new', tags: ['a'] };
const mine = { ...start }; // CAUSE
mine.name = 'mine';
mine.tags.push('b');
console.log(start.tags.length);
