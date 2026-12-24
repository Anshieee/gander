import type { Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";

/**
 * The address that an instruction has as a plain number, as in `mov edi, 0x402010`. That only happens
 * in an image that never moves. It is a guess: a number can have the value of an address by chance.
 */
export function numberReference({ operation }: Instruction, code: Code, memory: Memory): Address | null {
  if (!memory.fixedAddress || operation.kind !== "address") return null;
  const { base, index, displacement } = operation.of;
  if (base !== null || index !== null) return null;
  const number = address(BigInt.asUintN(64, displacement));
  if (memory.mappingOf(number) === null) return null;
  return code.isData(number) ? (memory.isFileTable(number) ? null : number) : code.looksLikeFunction(number) ? number : null;
}
