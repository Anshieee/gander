import type { RegisterValues } from "../../debugger/index.ts";
import { integerOf } from "./integers.ts";

const PART = /([+-]?)\s*(\w+)\s*/y;

/** The address that the user means with "0x7ffe10", "rsp" or "rbp-0x20". null: it is not an address. Numbers are hexadecimal. */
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
    const number = /^(?:0x)?([0-9a-f]+)$/i.exec(word)?.[1];
    if (!register && number === undefined) return null;
    const value = register ? integerOf(register) : BigInt(`0x${number}`);
    address += sign === "-" ? -value : value;
  }
  return address;
}
