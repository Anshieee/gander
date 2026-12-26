import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";

const NOT_SURE = 16n;

/**
 * For `table[i - 1]` the compiler can put an address before the table in the instruction, which is in the variable before it.
 * So for an access with an index, the last bytes of a variable say nothing about which one it is.
 */
export function canBeOfNext({ names, variables }: OpenImage, at: Address): boolean {
  const variable = variables.at(at) ?? names.sizedAt(at);
  return variable !== null && variable !== undefined && at !== variable.address && at + NOT_SURE >= variable.address + BigInt(variable.size ?? 0);
}
