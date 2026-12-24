import type { Target } from "../../debugger/index.ts";
import { type Address } from "../../shared/index.ts";

/** The 8 bytes of a register or of the memory. */
export function integerBytes(value: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt.asUintN(64, value), true);
  return bytes;
}

export const integerOf = (bytes: Uint8Array): bigint => new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true);

/** The memory exists, because gander or the program itself uses it. */
export const readInteger = async (target: Target, at: Address): Promise<bigint> => integerOf((await target.read(at, 8))!);
