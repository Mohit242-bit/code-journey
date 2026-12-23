var Shop = function () { function Shop(name) { if (!(this instanceof Shop)) return new Shop(name); this.name = name; } Shop.prototype = { constructor: Shop, hi: function () { var self = this; return [1, 2].map(function (n) { return self.name + n; }); } }; return Shop; }();
console.log(Shop('a').hi(), new Shop('b').hi());
(function (root, factory) { if (typeof define === 'function' && define.amd) define([], factory); else if (typeof module === 'object' && module.exports) module.exports = factory(); else root.lib = factory(); }(this, function () { return { version: 1 }; }));
console.log(module.exports); undeclared = 5; console.log(undeclared, global.undeclared, delete global.undeclared, typeof undeclared);
var i = 0, n = 0; for (i in [5, 6]) n += i; console.log(n, i); with ({ q: 1 }) { console.log(q); } if (true) function inIf() { return 1; } console.log(typeof inIf);
function dup(a, a) { return a; } console.log(dup(1, 2), 010, (function () { return !this === false; })());
var x = 1; function shadow() { console.log(x); var x = 2; return x; } console.log(shadow()); a: b: for (var z = 0; z < 2; z++) { continue a; } console.log(z)
var no = 1
var semi = no
;[1, 2].forEach(function (q) { semi += q })
console.log(semi)
