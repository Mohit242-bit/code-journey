function* count(n) { try { for (let i = 0; i < n; i++) { const got = yield i; if (got) console.log('got', got); } return 'end'; } finally { console.log('closed'); } }
console.log([...count(3)]); const g = count(5); console.log(g.next(), g.next('x'), g.return('stop'), g.next());
function* both() { const r = yield* count(2); console.log('r', r); yield* ['a', 'b']; yield* inner(); } function* inner() { yield 'in'; }
for (const x of both()) console.log(x);
for (const x of count(10)) { if (x === 1) break; }
const t = count(2); t.next(); try { t.throw(new Error('thrown in')); } catch (e) { console.log(e.message); }
const range = { from: 1, to: 4, [Symbol.iterator]() { let at = this.from, end = this.to; return { next: () => (at <= end ? { value: at++, done: false } : { value: undefined, done: true }) }; } };
console.log([...range], Math.max(...range), Array.from(range, x => x * x)); const [p, q] = range; console.log(p, q);
function* tree(n) { if (!n) return; yield* tree(n.l); yield n.v; yield* tree(n.r); }
console.log([...tree({ v: 2, l: { v: 1 }, r: { v: 3, r: { v: 4 } } })]);
function* fib() { let [a, b] = [0, 1]; while (true) { yield a; [a, b] = [b, a + b]; } }
for (const f of fib()) { if (f > 30) break; process.stdout.write(f + ' '); } console.log();
