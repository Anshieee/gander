import type { Target } from "../../debugger/index.ts";
import type { Decoder } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";

const MAX_INSTRUCTION = 15;

/** Where the call at an address returns. null: it is not a call. */
export async function returnOfCallAt(target: Target, decoder: Decoder, pc: Address): Promise<Address | null> {
  const bytes = await target.read(pc, MAX_INSTRUCTION);
  const instruction = bytes && decoder.load(pc, bytes).block(0)[0];
  return instruction?.flow.kind === "call" ? address(pc + BigInt(instruction.size)) : null;
}
