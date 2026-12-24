// Uses the library handlebars (its files are copied beside this one)
const Handlebars = require('./handlebars/dist/cjs/handlebars').default;

Handlebars.registerHelper('money', n => n.toFixed(2));
Handlebars.registerPartial('row', '  <li>{{@index}} {{name}}: {{money price}}</li>\n');
const text = `<ul>
{{#each items}}
  {{> row}}
  {{#unless @last}}
  <hr>
  {{/unless}}
{{/each}}
</ul>
{{#if open}}
open{{else}}
closed
{{/if}}
{{#with owner}}{{first}} {{last}} of {{../shop}}{{/with}}
{{#each tags as |tag i|}}{{i}}={{tag}} {{/each}}
{{{raw}}} {{raw}} {{lookup tags 1}} {{owner.first}} {{#each none}}x{{else}}empty{{/each}}
`;
const view = { shop: 'Corner', open: false, items: [{ name: 'tea', price: 3.5 }, { name: 'cup', price: 7 }, { name: 'gum', price: 0.5 }], owner: { first: 'Ann', last: 'Lee' }, tags: ['a', 'b'], raw: '<b>&</b>', none: [] };
console.log(Handlebars.compile(text)(view));
