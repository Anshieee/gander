// Runs the same report in WebAssembly under Bun: bun run-wasm.ts module.wasm file...
const [wasm, ...paths] = Bun.argv.slice(2)
const module = await WebAssembly.compile(await Bun.file(wasm!).arrayBuffer())
console.error("imports:", JSON.stringify(WebAssembly.Module.imports(module)))
for (const path of paths) {
  const data = await Bun.file(path).bytes()
  const { exports } = await WebAssembly.instantiate(module, {})
  const { memory, buffer, run } = exports as { memory: WebAssembly.Memory; buffer(size: number): number; run(data: number, size: number): number }
  const start = performance.now()
  const at = buffer(data.length)
  new Uint8Array(memory.buffer, at, data.length).set(data)
  const result = run(at, data.length)
  const size = new DataView(memory.buffer).getUint32(result, true)
  const text = new TextDecoder().decode(new Uint8Array(memory.buffer, result + 4, size))
  console.error(`${path}: ${(performance.now() - start).toFixed(0)} ms, memory ${(memory.buffer.byteLength / 1e6).toFixed(0)} MB`)
  process.stdout.write(text)
}

export {}
