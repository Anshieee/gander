import type { Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { Reference, References } from "./references.ts";
import type { Walk } from "./walk.ts";

/** The number in an instruction that can have the size of an address. Those of `and`, `or`, `test` and `add` are almost never one. */
function fullNumber({ operation }: Instruction): bigint | null {
  switch (operation.kind) {
    case "address": return operation.of.base === null && operation.of.index === null ? operation.of.displacement : null;
    case "store": return operation.width === 8 ? operation.number : null;
    case "compareMemory": case "compareRegister": return operation.width === 8 ? operation.with : null;
    case "push": return operation.number;
    default: return null;
  }
}

/** The address that an instruction has as a plain number, as in `mov edi, 0x402010` or `push 0x402010`. That only happens in an image that never moves. */
export function numberIn(instruction: Instruction, memory: Memory): Address | null {
  const number = memory.fixedAddress ? fullNumber(instruction) : null;
  if (number === null) return null;
  const at = address(BigInt.asUintN(64, number));
  return memory.mappingOf(at) === null ? null : at;
}

/** What the number in an instruction points to. It is a guess: a number can have the value of an address by chance. */
export function numberReference(instruction: Instruction, code: Code, memory: Memory): Address | null {
  const number = numberIn(instruction, memory);
  if (number === null) return null;
  if (!code.isData(number)) return code.looksLikeFunction(number) ? number : null;
  // A loop compares its register with the end of a variable, and another one can start there.
  return instruction.operation.kind === "compareRegister" || memory.isFileTable(number) ? null : number;
}

/** The address in the instruction for an access with a register, as in `[rax*8 + 0x5100]`. That only happens in an image that never moves. */
export function indexedReference({ access, operation }: Instruction, code: Code, memory: Memory): Address | null {
  const operand = access ?? (operation.kind === "address" ? operation.of : null);
  if (!memory.fixedAddress || !operand || (operand.base === null && operand.index === null) || operand.displacement <= 0n) return null;
  const at = address(operand.displacement);
  return memory.mappingOf(at) !== null && code.isData(at) && !memory.isFileTable(at) ? at : null;
}

/** The code uses something through `indexedReference`, so the address can be a bit before what it reads. */
export function isIndexed(code: Code, memory: Memory, { from, to }: Reference): boolean {
  return memory.fixedAddress && indexedReference(code.block(from)[0]!, code, memory) === memory.addressOf(to);
}

/** The numbers that turned out to be the address of a function, as what uses them. `starts`: where the functions start. */
export function referencesOfNumbers(numbers: Walk["codeNumbers"], starts: ReadonlySet<number>, code: Code, memory: Memory): References {
  return Uint32Array.from(numbers.filter(({ to }) => starts.has(to)).flatMap(({ from, to }) => [from, memory.offsetOf(code.addressOf(to))!]));
}
