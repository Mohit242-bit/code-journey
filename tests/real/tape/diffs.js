// Uses the library diff (its files are copied beside this one)
const diff = require('./diff');

const before = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n', after = 'one\n2\nthree\nfour\nfive\nsix\nseven\neight\nnine\nnine and a half\nten\n';
console.log(diff.diffChars('kitten', 'sitting').map(p => (p.added ? '+' : p.removed ? '-' : '=') + p.value).join(' '));
console.log(diff.diffWords('the quick fox', 'the slow old fox').map(p => (p.added ? '+' : p.removed ? '-' : '=') + p.value).join('|'));
const patch = diff.createPatch('list.txt', before, after, 'old', 'new', { context: 2 });
console.log(patch);
console.log(diff.applyPatch(before, patch) === after);
console.log(diff.diffArrays([1, 2, 3, 4], [1, 3, 4, 5]).map(p => p.count + (p.added ? ' new' : p.removed ? ' gone' : ' same')).join(', '));
