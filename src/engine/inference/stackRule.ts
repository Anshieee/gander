import type { Register } from "../../decoder/index.ts";
import type { CallFrames } from "../../loaders/index.ts";
import { RBP, RSP } from "./state.ts";

/** The registers that compilers use for the frame, by their numbers in DWARF. */
const REGISTERS = new Map<number, Register>([[6, RBP], [7, RSP]]);
/** The frame address of DWARF is `rsp` before the call, and a function starts after the return address was pushed. */
export const RETURN_ADDRESS = 8;

/** What `.eh_frame` says of the stack before an instruction: how far a register is from `rsp` at the start of the function. */
export function stackRuleAt(callFrames: CallFrames, address: bigint): { register: Register; offset: number } | null {
  const frame = callFrames.at(address)?.frameAddress;
  if (!frame || !("register" in frame)) return null;
  const register = REGISTERS.get(frame.register);
  return register === undefined ? null : { register, offset: RETURN_ADDRESS - Number(frame.offset) };
}
