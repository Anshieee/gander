// PROTOTYPE. bun bench.ts <thin Mach-O> [MB]
import { Decoder, DecoderOptions, Instruction, InstructionInfoFactory } from "iced-x86";
import { readCode } from "./code.ts";
import { type Decode, RECORD, decodeAll, openNative, openWasm } from "./decoders.ts";

const code = await readCode(process.argv[2]!, Number(process.argv[3] ?? 10) * 1e6);
console.log(`${code.arm64 ? "ARM64" : "x86-64"}, ${(code.bytes.length / 1e6).toFixed(1)} MB of code`);

function measure(name: string, run: () => number) {
  run();
  const times: number[] = [];
  let count = 0;
  for (let i = 0; i < 3; i++) { const t = performance.now(); count = run(); times.push(performance.now() - t); }
  const ms = times.sort((a, b) => a - b)[1]!;
  console.log(`${name.padEnd(34)} ${ms.toFixed(0).padStart(6)} ms  ${(code.bytes.length / 1e3 / ms).toFixed(1).padStart(6)} MB/s  ${count} instructions`);
}
const sweep = (decode: Decode, detail: boolean, text = false) => () => {
  let n = 0, calls = 0;
  for (const { count, records } of decodeAll(decode, code, detail, text)) {
    n += count;
    for (let i = 0; i < count; i++) if (records.getUint8(i * RECORD + 7) === 2) calls++; // read a field, as real code would
  }
  return n + calls * 0;
};

const native = openNative(), wasm = await openWasm();
measure("capstone native, boundaries", sweep(native, false));
measure("capstone native, with registers", sweep(native, true));
measure("capstone wasm, boundaries", sweep(wasm, false));
measure("capstone wasm, with registers", sweep(wasm, true));
if (!code.arm64) {
  measure("iced-x86 wasm, one by one", () => {
    const decoder = new Decoder(64, code.bytes, DecoderOptions.None);
    decoder.ip = code.address;
    const instruction = new Instruction();
    let n = 0, calls = 0;
    while (decoder.canDecode) { decoder.decodeOut(instruction); n++; if (instruction.flowControl === 5) calls++; }
    decoder.free(); instruction.free();
    return n + calls * 0;
  });
  measure("iced-x86 wasm, with registers", () => {
    const decoder = new Decoder(64, code.bytes, DecoderOptions.None);
    decoder.ip = code.address;
    const instruction = new Instruction(), factory = new InstructionInfoFactory();
    let n = 0, used = 0;
    while (decoder.canDecode) {
      decoder.decodeOut(instruction); n++;
      const info = factory.info(instruction);
      for (const register of info.usedRegisters()) { used += register.access; register.free(); }
      info.free();
    }
    decoder.free(); instruction.free(); factory.free();
    return n + used * 0;
  });
}
{
  const screen = { ...code, bytes: code.bytes.subarray(0, 400) };
  for (const [name, decode] of [["native", native], ["wasm", wasm]] as const) {
    const t = performance.now();
    for (let i = 0; i < 1000; i++) decode(screen, true, true).text();
    console.log(`one screen of text (400 bytes), ${name}: ${((performance.now() - t) / 1000).toFixed(3)} ms`);
  }
}
