const readline = require('readline');
console.log(process.argv.length, process.argv.slice(2), process.execArgv.length);
const rl = readline.createInterface({ input: process.stdin }); const lines = [];
rl.on('line', line => { lines.push(line); if (lines.length === 1) { const n = +line; console.log('n is', n); } });
rl.on('close', () => { const nums = lines.slice(1, 3).map(l => l.split(' ').map(Number)); let t = 0; for (const [a, b] of nums) t += a * b; console.log(t, lines.at(-1)); process.exitCode = 0; });
