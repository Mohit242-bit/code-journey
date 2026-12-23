const [n, ...rest] = require('fs').readFileSync(0, 'utf8').trim().split('\n'); console.log(Number(n) + 1, rest); process.stdout.write('no end of line');
