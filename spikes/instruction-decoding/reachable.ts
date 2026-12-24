// PROTOTYPE. llvm-objdump ... | bun reachable.ts <thin x86-64 Mach-O> <MB>
// A straight sweep also decodes jump tables, where no answer is right. This follows
// the code from each function start and compares the three decoders only there.
import { Code as Opcode, Decoder, DecoderOptions, FlowControl, Instruction } from "iced-x86";
import { loadProgram } from "../evaluator/macho.ts";
import { readCode } from "./code.ts";
import { openNative } from "./decoders.ts";

const path = process.argv[2]!;
const code = await readCode(path, Number(process.argv[3]) * 1e6);
const base = Number(code.address);
const llvm = new Map<number, string>();
let last = -1;
for await (const line of console) {
  const match = /^\s*([0-9a-f]+):\s+(.*)$/.exec(line);
  if (match) { last = parseInt(match[1]!, 16) - base; llvm.set(last, match[2]!); }
}
const work = (await loadProgram(path)).starts.map((start) => start - base).filter((at) => at < last - 16);
const functions = work.length;
const seen = new Set<number>();
const decode = openNative();
const instruction = new Instruction();
const decoder = new Decoder(64, code.bytes, DecoderOptions.None);
const problems = new Map<string, { count: number; example: string }>();
const report = (kind: string, at: number) => {
  const entry = problems.get(kind) ?? { count: 0, example: `${(at + base).toString(16)}: ${Buffer.from(code.bytes.subarray(at, at + 10)).toString("hex")} | ${llvm.get(at)}` };
  entry.count++; problems.set(kind, entry);
};
while (work.length) {
  let at = work.pop()!;
  while (at >= 0 && at < last - 16 && !seen.has(at)) {
    seen.add(at);
    decoder.position = at; decoder.ip = BigInt(at + base);
    decoder.decodeOut(instruction);
    const size = instruction.length, flow = instruction.flowControl;
    const { records } = decode({ ...code, bytes: code.bytes.subarray(at, at + 15), address: BigInt(at + base) }, true, false);
    const iced = instruction.code !== Opcode.INVALID, capstone = records.getUint16(4, true) !== 0;
    if (!iced) report("iced-x86 cannot decode", at);
    if (!capstone) report("capstone cannot decode", at);
    if (!llvm.has(at) || llvm.get(at)!.startsWith("<unknown>")) report("llvm has no instruction here", at);
    if (iced && capstone && records.getUint8(6) !== size) report("iced-x86 and capstone disagree on size", at);
    const zeros = !(code.bytes[at + size] || code.bytes[at + size + 1]); // llvm-objdump skips runs of zeros
    if (iced && !zeros && !llvm.has(at + size)) report("iced-x86 and llvm disagree on size", at);
    if (!iced) break;
    const target = instruction.nearBranchTarget;
    if (target) {
      if (capstone && records.getBigUint64(8, true) !== target) report("iced-x86 and capstone disagree on target", at);
      if (flow !== FlowControl.Call) work.push(Number(target) - base);
    }
    if (flow === FlowControl.UnconditionalBranch || flow === FlowControl.IndirectBranch || flow === FlowControl.Return || flow === FlowControl.Exception) break;
    at += size;
  }
}
console.log(`${functions} functions, ${seen.size} reachable instructions`);
for (const [kind, { count, example }] of problems) console.log(`  ${count} x ${kind}   e.g. ${example}`);
if (process.argv[4]) await Bun.write(process.argv[4], Uint32Array.from([...seen].sort((a, b) => a - b)));
