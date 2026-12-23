'use strict';
let tax = 0.2;
exports.price = net => net * (1 + tax);
exports.setTax = t => { tax = t; exports.tax = t; };
exports.tax = tax;
