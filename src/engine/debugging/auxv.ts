import { integerOf } from "../run/integers.ts";

/** The type of the entry with the first instruction of the program. */
const ENTRY = 9;

/** Where the program starts, from the values that the system gives to a new process. */
export function entryOf(auxv: Uint8Array): bigint {
  for (let at = 0; at + 16 <= auxv.length; at += 16) if (integerOf(auxv.subarray(at)) === BigInt(ENTRY)) return integerOf(auxv.subarray(at + 8));
  return 0n;
}
