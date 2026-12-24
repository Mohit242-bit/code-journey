// Uses the library js-yaml (its files are copied beside this one)
const yaml = require('./js-yaml');

const text = `
shop: Corner
open: true
items:
  - {name: tea, price: 3.5, tags: [hot, green]}
  - name: cup
    price: 7
    note: |
      two
        deeper
      lines
  - name: gum
    price: -12
    note: >-
      one long
      line

      next
base: &b {a: 1, b: 2}
more:
  <<: *b
  b: 5
  c: 0x1F
  d: 0o17
"quoted \\u0041": 'it''s'
nothing: ~
`;
const data = yaml.load(text);
for (const [key, value] of Object.entries(data)) console.log(key, '=', JSON.stringify(value));
console.log(yaml.dump({ a: data.base, b: data.base, list: [[1, 2], { x: 'yes', y: 'a: b' }], text: 'two\nlines\n', empty: [], long: 'word '.repeat(20).trim(), flag: 'true' }, { lineWidth: 40 }));
