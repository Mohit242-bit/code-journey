#!/usr/bin/env node
import fs, { readFileSync } from 'node:fs';
import * as all from './lib/modern.mjs';
import twice, { PI, up, changes, raise as more } from './lib/modern.mjs';
import shop from './lib/shop.js';
import { createRequire } from 'module';
const require = createRequire(import.meta.url), data = require('./lib/data.json');
up(); more();
console.log(twice(4), PI, changes, all.counter, Object.keys(all).join(), shop.name, data.list, import.meta.url.endsWith('modules.mjs'), typeof fs.existsSync, this);
const text = await new Promise(r => setTimeout(() => r('awaited at the top'), 2));
console.log(text, readFileSync(new URL(import.meta.url)).length > 100);
const { up: again } = await import('./lib/modern.mjs'); again(); console.log(changes);
for await (const x of (async function* () { yield 1; yield 2; })()) console.log(x);
export const mine = 1; class Local { static x = 5; } export { Local as default };
