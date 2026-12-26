import type { Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { References } from "./references.ts";
import type { Walk } from "./walk.ts";

/** The address that an instruction has as a plain number, as in `mov edi, 0x402010`. That only happens in an image that never moves. */
export function numberIn({ operation }: Instruction, memory: Memory): Address | null {
  if (!memory.fixedAddress || operation.kind !== "address") return null;
  const { base, index, displacement } = operation.of;
  if (base !== null || index !== null) return null;
  const number = address(BigInt.asUintN(64, displacement));
  return memory.mappingOf(number) === null ? null : number;
}

/** What the number in an instruction points to. It is a guess: a number can have the value of an address by chance. */
export function numberReference(instruction: Instruction, code: Code, memory: Memory): Address | null {
  const number = numberIn(instruction, memory);
  if (number === null) return null;
  return code.isData(number) ? (memory.isFileTable(number) ? null : number) : code.looksLikeFunction(number) ? number : null;
}

/** The address in the instruction for an access with a register, as in `[rax*8 + 0x5100]`. That only happens in an image that never moves. */
export function indexedReference({ access, operation }: Instruction, code: Code, memory: Memory): Address | null {
  const operand = access ?? (operation.kind === "address" ? operation.of : null);
  if (!memory.fixedAddress || !operand || (operand.base === null && operand.index === null) || operand.displacement <= 0n) return null;
  const at = address(operand.displacement);
  return memory.mappingOf(at) !== null && code.isData(at) && !memory.isFileTable(at) ? at : null;
}

/** The code at a position uses something through `indexedReference`, so the address can be a bit before what it reads. */
export function isIndexed(code: Code, memory: Memory, position: number): boolean {
  return memory.fixedAddress && indexedReference(code.block(position)[0]!, code, memory) !== null;
}

/** The numbers that turned out to be the address of a function, as what uses them. `starts`: where the functions start. */
export function referencesOfNumbers(numbers: Walk["codeNumbers"], starts: ReadonlySet<number>, code: Code, memory: Memory): References {
  return Uint32Array.from(numbers.filter(({ to }) => starts.has(to)).flatMap(({ from, to }) => [from, memory.offsetOf(code.addressOf(to))!]));
}
