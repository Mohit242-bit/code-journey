const wait = (ms, v) => new Promise(r => setTimeout(r, ms, v));
async function step(n) { await null; if (n === 2) throw new TypeError('two'); await wait(n); return n * 10; }
class Loader { #n = 0; async load() { this.#n++; const v = await step(1); return [this.#n, v]; } }
async function* ticks(n) { for (let i = 0; i < n; i++) { await wait(1); yield i; } }
(async function main() {
  console.log(await step(1), await Promise.all([step(3), step(1), 5]));
  try { await step(2); } catch (e) { console.log('caught', e.message); } finally { console.log('finally'); }
  const all = await Promise.allSettled([step(2), step(0)]); console.log(all.map(a => a.status));
  for await (const t of ticks(3)) { if (t === 2) break; console.log('tick', t); }
  for await (const x of [wait(2, 'late'), 'now']) console.log(x);
  console.log(await new Loader().load(), await Promise.race([wait(50, 'slow'), wait(1, 'fast')]), await { then(ok) { ok('thenable'); } });
  const results = []; await Promise.all([3, 1, 2].map(async n => { await wait(n * 3); results.push(n); })); console.log(results);
  const arrow = async x => (await wait(1, x)) + 1; console.log(await arrow(1));
  let sum = 0; for (const n of [1, 2, 3]) sum += await wait(1, n); console.log(sum);
  return 'main done';
})().then(v => { console.log(v); return step(2); }).catch(e => 'saved ' + e.message).then(console.log).finally(() => console.log('last'));
Promise.reject(new Error('handled later')).catch(() => {}); queueMicrotask(() => console.log('micro')); setImmediate(() => console.log('immediate')); process.nextTick(() => console.log('tick'));
console.log('sync end');
