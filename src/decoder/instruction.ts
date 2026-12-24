import type { Address } from "../shared/index.ts";

/** Where the program goes after an instruction. A `to` of null is computed when the program runs. */
export type Flow =
  | { kind: "next" }
  | { kind: "jump"; to: Address | null }
  | { kind: "conditionalJump"; to: Address | null }
  | { kind: "call"; to: Address | null }
  | { kind: "return" }
  /** An instruction that ends the program, such as ud2 or int3. */
  | { kind: "stop" }
  /** The bytes are not an instruction. */
  | { kind: "invalid" };

export interface Instruction {
  /** The place in the loaded code. */
  offset: number;
  size: number;
  flow: Flow;
  /** The fixed address that it reads, writes or computes, as in `lea rax, [rip + 8]`. */
  memory: Address | null;
}

export interface InstructionText { mnemonic: string; operands: string }
