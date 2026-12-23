const { a, b: { c = 5, ...rest } = {}, ...others } = { a: 1, b: { d: 2, e: 3 }, f: 4, g: 5 };
console.log(a, c, rest, others);
let [x, , y = 7, ...tail] = [1, 2, undefined, 4, 5];
console.log(x, y, tail);
[x, y] = [y, x]; console.log(x, y);
const o = { list: [] }; [o.first, o.list[2], ...o.more] = 'hello'; console.log(o);
({ x, y: o.y = 3 } = { x: 'new' }); console.log(x, o.y);
function draw({ size = 1, at: [px, py] = [0, 0], ...style } = {}, ...more) { return [size, px, py, style, more]; }
console.log(draw(), draw({ size: 3, at: [4, 5], color: 'red' }, 1, 2));
for (const [key, { v = 0 } = {}] of Object.entries({ p: { v: 1 }, q: {}, r: undefined })) console.log(key, v);
for (const { length } of ['a', 'bb']) console.log(length);
const key = 'dyn'; const { [key]: got = 'none', [`${key}2`]: got2 } = { dyn2: 5 }; console.log(got, got2);
const made = { [key + 1]: 1, 'b-c': 2, 3: 'three', key, f() { return this.key; }, get g() { return 'g' + this.key; }, async *h() {}, ...{ z: 1 }, ...null, ...'ab' };
console.log(made, made.f(), made.g);
const [first = (() => 'made')()] = []; console.log(first);
const swap = ([p, q]) => [q, p]; console.log(swap([1, 2]), [[1, 2], [3, 4]].map(([p, q]) => p * q));
let u; ({ u = 4 } = { u: null }); console.log(u); [u = 3] = [undefined]; console.log(u);
const map = new Map([['k', { deep: [1, 2] }]]); for (const [name, { deep: [, two] }] of map) console.log(name, two);
