import { integerOf } from "../run/integers.ts";

/** The types of the entries with the address of the segments of the program, and with its first instruction. */
const TYPES = { segments: 3, entry: 9 };

/** Something about the program, from the values that the system gives to a new process. */
export function fromAuxv(auxv: Uint8Array, what: keyof typeof TYPES): bigint {
  for (let at = 0; at + 16 <= auxv.length; at += 16) if (integerOf(auxv.subarray(at)) === BigInt(TYPES[what])) return integerOf(auxv.subarray(at + 8));
  return 0n;
}
