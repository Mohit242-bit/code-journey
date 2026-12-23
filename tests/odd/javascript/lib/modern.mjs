export default function twice(n) { return n * 2; }
export const PI = 3.14, counter = { n: 0 };
export let changes = 1;
export function up() { counter.n++; changes++; }
export { up as raise };
