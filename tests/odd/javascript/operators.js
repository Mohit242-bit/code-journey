let n = 5, o = { v: 1, deep: { w: [1, 2, 3] }, no: null, f() { return this.v; } }, s = '';
n += 2; n -= 1; n *= 3; n /= 2; n %= 5; n **= 3; n <<= 1; n >>= 1; n |= 8; n &= 12; n ^= 5; n >>>= 1; console.log(n);
o.v++; ++o.v; o.v--; o.deep.w[1]++; o.deep.w[o.deep.w.length - 1] *= 4; o['v'] += 10; console.log(o, o.v++ + ++o.v, -o.v, +'3', ~7, !o, !!o, void 0, typeof o.x);
let e = null; e ??= 'set'; e ||= 'no'; e &&= e + '!'; o.x ??= 1; o.x ||= 2; o.x &&= 3; console.log(e, o.x);
console.log(o?.deep?.w?.[1], o.no?.a.b.c(), o.nope?.(), o.f?.(), o?.['f'](), o.no?.[n++], delete o?.x, o.deep?.w.map(q => q * 2).length);
console.log(1 < 2 && 'a' < 'b' || false, null ?? 'n', 0 ?? 1, 0 || 1, (1, 2, 3), n = 4, n, 2 ** 3 ** 0, (-2) ** 2, 7 % -3, -7 % 3, 5 / 0, 0 / 0, -0);
console.log('b' in { b: 1 }, [] instanceof Array, [1] == 1, null == undefined, NaN === NaN, '10' > '9', 10 > '9', 1 + '1', '3' * '4', [] + {}, 0.1 + 0.2);
for (let i = 0, j = 10; i < j; i += 3, j--) s += `${i}${j} `; console.log(s);
let i = 0; while (true) { if (++i > 5) break; if (i % 2) continue; s = i; } console.log(i, s);
do i--; while (i > 0); console.log(i);
outer: for (const a of [1, 2, 3]) { for (const b of [1, 2, 3]) { if (b === 2) continue outer; if (a === 3) break outer; console.log(a, b); } }
block: { if (i === 0) break block; console.log('never'); }
for (const k in { a: 1, b: 2 }) if (k === 'a') console.log(k); else console.log('else', k);
for (const k in 'ab') console.log(typeof k, k); for (;;) break; if (i) ; else console.log('empty');
switch (3) { case 1: console.log(1); break; default: console.log('d'); case 2: console.log('falls'); } switch (n) {}
console.log(((a, b) => a + b)(...[1, 2]), Math.max(...[1, 5, 3], 4), [...'abc', ...new Set([1, 1, 2])], ((a) => (b) => a)(1)(2));
let h = { n: { m: 1 } }; h.n.m = h.n = { m: 2 }; console.log(h); var v1 = 1, v2 = v1 + 1, v3; console.log(v1, v2, v3);
console.log(10n ** 20n, typeof 5n, BigInt(3) + 4n, 0xff, 1_000, 1e21, .5, 'a\tb', "it's", 'say "x"');
