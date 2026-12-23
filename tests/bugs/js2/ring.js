// OUT "{\"name\":\"a\"}"
const parent = { name: 'a', children: [] };
const child = { name: 'b' };
parent.children.push(child);
child.parent = parent; // CAUSE
console.log(JSON.stringify(parent));
