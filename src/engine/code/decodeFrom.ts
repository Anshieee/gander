import type { Decoder, Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";

/** What an instruction can have at most. */
const MAX_SIZE = 15;

export interface DecodedInstruction {
  address: Address;
  bytes: Uint8Array;
  /** null: the first byte is not the start of an instruction. */
  text: string | null;
  instruction: Instruction;
}

/** How many bytes `count` instructions can have. */
export const sizeOfCode = (count: number) => count * MAX_SIZE;

/** Reads bytes as code, one instruction after the other, also when the program does not go from one to the next. A byte that is not code counts as one. */
export function decodeFrom(decoder: Decoder, start: Address, bytes: Uint8Array, count: number): DecodedInstruction[] {
  const code = decoder.load(start, bytes);
  const rows: DecodedInstruction[] = [];
  for (let next = 0; next < bytes.length && rows.length < count;) {
    for (const instruction of code.block(next)) {
      const isCode = instruction.flow.kind !== "invalid";
      const { offset } = instruction;
      next = offset + (isCode ? instruction.size : 1);
      const { mnemonic, operands } = isCode ? code.text(offset) : { mnemonic: "", operands: "" };
      rows.push({ address: address(start + BigInt(offset)), bytes: bytes.slice(offset, next), text: isCode ? `${mnemonic} ${operands}`.trim() : null, instruction });
      if (rows.length === count) break;
    }
  }
  return rows;
}
