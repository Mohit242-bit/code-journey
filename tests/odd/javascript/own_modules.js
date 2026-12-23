const { price, setTax, default: missing } = require('./lib/prices'), shop = require('./lib/shop.js'), data = require('./lib/data.json'), path = require('node:path');
const again = require('./lib/prices');
setTax(0.5); console.log(price(10), again.tax, missing, shop.name, new shop.Shop('x').open(), data.list.length, path.basename(__filename), require.main === module, module.children.length > 1);
import('./lib/modern.mjs').then(m => console.log(m.default(3), m.PI, m.counter.n, Object.keys(m)));
