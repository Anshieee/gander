// PROTOTYPE. llvm-objdump ... | bun accuracy.ts <thin Mach-O> <MB>
// Compares instruction starts, names and branch targets, line by line.
import { Code, Decoder, DecoderOptions, Instruction } from "iced-x86";
import { readCode } from "./code.ts";
import { RECORD, decodeAll, openNative, openWasm } from "./decoders.ts";

const code = await readCode(process.argv[2]!, Number(process.argv[3]) * 1e6);
interface Line { mnemonic: string; target: bigint | null; raw: string }
const llvm = new Map<number, Line>();
let last = -1;
for await (const line of console) {
  const match = /^\s*([0-9a-f]+):\s+(\S+)\s*(.*)$/.exec(line);
  if (!match) continue;
  last = Number(BigInt(`0x${match[1]}`) - code.address);
  const target = /0x([0-9a-f]+) </.exec(match[3]!);
  llvm.set(last, { mnemonic: match[2]!, target: target ? BigInt(`0x${target[1]}`) : null, raw: `${match[2]} ${match[3]}` });
}
for (const [name, decode] of [["native", openNative()], ["wasm", await openWasm()]] as const) {
  let same = 0, starts = 0, targets = 0, wrongTargets = 0, undecoded = 0;
  const names = new Map<string, { count: number; example: string }>();
  for (const { count, records, text, start } of decodeAll(decode, code, true, true)) {
    const lines = text().split("\n");
    for (let i = 0; i < count; i++) {
      const at = start + records.getUint32(i * RECORD, true);
      if (at > last) break;
      const expected = llvm.get(at);
      if (!records.getUint16(i * RECORD + 4, true)) undecoded++;
      if (!expected) { starts++; continue; }
      const [mnemonic, operands] = lines[i]!.split("\t") as [string, string];
      // LLVM writes "movi.2d v0" where Capstone writes "movi v0.2d".
      if (mnemonic === expected.mnemonic || mnemonic === expected.mnemonic.replace(/\.\d*[bhsdq]$/, "")) same++;
      else {
        const key = `${mnemonic} / ${expected.mnemonic}`;
        const entry = names.get(key) ?? { count: 0, example: `${(code.address + BigInt(at)).toString(16)}: ${mnemonic} ${operands}  |  ${expected.raw}` };
        entry.count++; names.set(key, entry);
      }
      const kind = records.getUint8(i * RECORD + 7);
      if (expected.target !== null && /^(b|j|call|cb|tb)/.test(expected.mnemonic)) {
        targets++;
        if ((kind !== 1 && kind !== 2) || records.getBigUint64(i * RECORD + 8, true) !== expected.target) wrongTargets++;
      }
    }
  }
  console.log(`${name}: ${llvm.size} llvm lines; same name ${same}; starts llvm does not have ${starts}; not decoded ${undecoded}; branch targets ${targets}, wrong ${wrongTargets}`);
  if (name === "native") for (const [key, { count, example }] of [...names].sort((a, b) => b[1].count - a[1].count).slice(0, 12)) console.log(`  ${count} x ${key}   e.g. ${example}`);
}
if (!code.arm64) {
  const decoder = new Decoder(64, code.bytes, DecoderOptions.None);
  decoder.ip = code.address;
  const instruction = new Instruction();
  let starts = 0, undecoded = 0, found = 0, targets = 0, wrongTargets = 0;
  while (decoder.canDecode) {
    const at = decoder.position;
    if (at > last) break;
    decoder.decodeOut(instruction);
    if (instruction.code === Code.INVALID) undecoded++;
    const expected = llvm.get(at);
    if (!expected) { starts++; continue; }
    found++;
    if (expected.target !== null && /^(j|call)/.test(expected.mnemonic)) { targets++; if (instruction.nearBranchTarget !== expected.target) wrongTargets++; }
  }
  console.log(`iced-x86: starts that agree ${found}; starts llvm does not have ${starts}; not decoded ${undecoded}; branch targets ${targets}, wrong ${wrongTargets}`);
}
