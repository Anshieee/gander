// PROTOTYPE. What do bigint addresses cost as Map keys, compared with numbers?
const N = 30_000, ROUNDS = 100;
const numbers = Array.from({ length: N }, (_, i) => 0x100000000 + i * 256);
const bigints = numbers.map(BigInt);
function measure<K>(name: string, keys: K[]) {
  const map = new Map(keys.map((key, i) => [key, i]));
  let sum = 0;
  const run = () => { for (let r = 0; r < ROUNDS; r++) for (const key of keys) sum += map.get(key)!; };
  run();
  const start = performance.now();
  run();
  console.log(`${name}: ${((performance.now() - start) * 1e6 / (N * ROUNDS)).toFixed(0)} ns per lookup (${sum})`);
}
measure("number", numbers);
measure("bigint", bigints);
