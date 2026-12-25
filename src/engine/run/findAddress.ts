import type { RegisterValues } from "../../debugger/index.ts";
import { integerOf } from "./integers.ts";
import { REGISTERS } from "./liveValues.ts";

const PART = /([+-]?)\s*(\w+)\s*/y;
const NO_VALUES: RegisterValues = new Map([...REGISTERS, "rip"].map((name) => [name, new Uint8Array(8)]));

/** Says if `findAddress` can read it, before there is a process. */
export const isAddressText = (text: string): boolean => findAddress(text, NO_VALUES) !== null;

/** The address that the user means with "0x7ffe10", "rsp" or "rbp-0x20". null: it is not an address. As in gdb, a number is decimal without `0x`. */
export function findAddress(text: string, registers: RegisterValues): bigint | null {
  let address = 0n;
  PART.lastIndex = 0;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  for (let at = 0; at < trimmed.length; at = PART.lastIndex) {
    const [, sign, word] = PART.exec(trimmed) ?? [];
    if (word === undefined || (at > 0 && sign === "")) return null;
    const known = registers.get(word.toLowerCase());
    const register = known?.length === 8 ? known : undefined;
    if (!register && !/^(?:0x[0-9a-f]+|\d+)$/i.test(word)) return null;
    const value = register ? integerOf(register) : BigInt(word);
    address += sign === "-" ? -value : value;
  }
  return address;
}
