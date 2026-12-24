// Damages random bytes and counts how a run ends: bun random-damage.ts module.wasm file runs
const [wasm, path, runs] = Bun.argv.slice(2)
const module = await WebAssembly.compile(await Bun.file(wasm!).arrayBuffer())
const original = await Bun.file(path!).bytes()
let seed = 1
const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit
const ends = new Map<string, number>()
let slowest = 0
for (let run = 0; run < Number(runs); run++) {
  const { exports } = await WebAssembly.instantiate(module, {})
  const { memory, buffer, run: report } = exports as any
  const at = buffer(original.length)
  const bytes = new Uint8Array(memory.buffer, at, original.length)
  bytes.set(original)
  for (let i = 0; i < 20; i++) bytes[random(original.length)] = random(256)
  const start = performance.now()
  let end = "finished"
  try { report(at, original.length) } catch (error) { end = String(error) }
  slowest = Math.max(slowest, performance.now() - start)
  ends.set(end, (ends.get(end) ?? 0) + 1)
}
console.log(path!.split("/").pop(), Object.fromEntries(ends), `slowest ${slowest.toFixed(0)} ms`)

export {}
