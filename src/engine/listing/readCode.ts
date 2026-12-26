import type { Address } from "../../shared/index.ts";
import { type DecodedInstruction, decodeFrom, sizeOfCode } from "../code/decodeFrom.ts";
import type { OpenImage } from "../openImage.ts";
import { describeAddress, describeNumber, describeUsed, type Reference } from "./reference.ts";

/** Up to `count` instructions from an address, also in data or in the middle of a function. There are fewer when the bytes of the file end. */
export function readCode(open: OpenImage, start: Address, count: number): (DecodedInstruction & { reference: Reference | null; number: Reference | null })[] {
  const { code, memory } = open;
  return decodeFrom(code.decoder, start, memory.readProgram(start, sizeOfCode(count)), count).map((row) => {
    const { instruction } = row;
    const target = "to" in instruction.flow ? instruction.flow.to : null;
    const number = describeNumber(open, instruction);
    const reference = target !== null ? describeAddress(open, target) : instruction.memory !== null ? describeUsed(open, instruction, instruction.memory, row.text?.split(" ")[0] ?? "") : number;
    // Code in the data can look like text, and a jump never goes to text.
    return { ...row, reference: target !== null && reference?.kind === "string" ? { kind: "address", address: target } : reference, number: instruction.memory === null ? null : number };
  });
}
