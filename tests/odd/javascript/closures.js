function counter(start = 0) { let n = start; return { up: () => ++n, down: () => n--, get now() { return n; } }; }
const a = counter(), b = counter(10);
a.up(); a.up(); b.down();
console.log(a.now, b.now, a.down(), a.now);
const list = [];
for (let i = 0; i < 3; i++) { list.push(() => i * 10); }
for (var j = 0; j < 3; j++) list.push(() => j);
for (const k of 'xy') { const kk = k + k; list.push(() => kk); }
console.log(list.map(f => f()));
const memo = f => { const seen = {}; return n => (n in seen ? seen[n] : (seen[n] = f(n))); };
const fib = memo(n => (n < 2 ? n : fib(n - 1) + fib(n - 2)));
console.log(fib(30));
const add = x => y => z => x + y + z;
console.log(add(1)(2)(3), (function () { return typeof this; })(), (() => typeof this)(), ((...r) => r.length)(1, 2, 3));
{ function inner() { return 'block'; } console.log(inner()); }
console.log(hoisted(), typeof later);
function hoisted() { return 'up'; }
var later = 1;
let x = 1; { let x = 2; { let x = 3; x++; console.log(x); } console.log(x); } console.log(x);
function args() { arguments[0] = 9; return [arguments.length, [...arguments], arguments[0]]; }
console.log(args(1, 2), args.length, args.toString().length, String(add));
const once = (f, done) => (...a) => (done ? undefined : (done = true, f(...a)));
const hello = once(n => 'hello ' + n); console.log(hello('a'), hello('b'));
