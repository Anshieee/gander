import type { Address } from "../shared/index.ts";

/** Where the program goes after an instruction. A `to` of null is computed when the program runs. */
export type Flow =
  | { kind: "next" }
  | { kind: "jump"; to: Address | null }
  | { kind: "conditionalJump"; to: Address | null; condition: Condition }
  | { kind: "call"; to: Address | null }
  | { kind: "return" }
  /** An instruction that ends the program, such as ud2 or int3. */
  | { kind: "stop" }
  /** The bytes are not an instruction. */
  | { kind: "invalid" };

/** The comparisons without sign protect a jump table, and the equal ones join the parts of a text. The jump happens when it is true. */
export type Condition = "below" | "belowOrEqual" | "aboveOrEqual" | "above" | "equal" | "notEqual" | "other";

/** A general register, from 0 to 15. eax and al count as rax. */
export type Register = number;

/** A place in memory: base + index * scale + displacement. */
export interface Operand { base: Register | null; index: Register | null; scale: number; displacement: bigint }

/**
 * What an instruction does with the general registers, for the ones that lead to a jump table, to a type or to a text.
 * It is not the full meaning of the instruction.
 */
export type Operation =
  | { kind: "other" }
  /** Also with a change of size, such as movzx. `width`: how many bytes it takes. */
  | { kind: "copy"; to: Register; from: Register; width: number }
  | { kind: "load"; to: Register; from: Operand; width: number }
  /** Also a fixed number, which has no registers in the operand. */
  | { kind: "address"; to: Register; of: Operand }
  | { kind: "add"; to: Register; from: Register }
  /** Also a subtraction of fewer than 8 bytes, which changes the register too. */
  | { kind: "compareRegister"; register: Register; with: bigint; width: number }
  | { kind: "compareMemory"; operand: Operand; with: bigint; width: number }
  | { kind: "mask"; to: Register; with: bigint }
  | { kind: "compareRegisters"; register: Register; from: Register }
  /** In any order. */
  | { kind: "compareWithMemory"; register: Register; operand: Operand; width: number }
  | { kind: "xorNumber"; register: Register; with: bigint }
  | { kind: "xorRegister"; register: Register; from: Register }
  | { kind: "xorMemory"; register: Register; operand: Operand; width: number }
  | { kind: "orNumber"; register: Register; with: bigint }
  | { kind: "orRegister"; register: Register; from: Register }
  /** It writes a register or a fixed number, and the other one is null. */
  | { kind: "store"; at: Operand; from: Register | null; number: bigint | null; width: number }
  /** A subtraction has a negative number, and it also compares the register with the number that it takes away. */
  | { kind: "addNumber"; register: Register; number: bigint; isSubtraction: boolean }
  /** Like `addNumber` in fewer than 8 bytes, so it cannot make an address. A subtraction with `sub` is a `compareRegister`. */
  | { kind: "addSmall"; to: Register; from: Register; number: bigint }
  /** By a fixed number, also with a shift: `shl rax, 4` multiplies by 16. */
  | { kind: "multiply"; to: Register; from: Register; by: bigint }
  /** A register, a number, or a value in memory when both are null. */
  | { kind: "push"; from: Register | null; number: bigint | null }
  | { kind: "pop"; register: Register }
  /** It takes the frame of the function away: rsp gets the value of rbp, and then rbp is popped. */
  | { kind: "leave" }
  /** A jump or a call to an address in a register or in memory. */
  | { kind: "jumpToRegister"; register: Register }
  | { kind: "jumpToMemory"; from: Operand };

export interface Instruction {
  /** The place in the loaded code. */
  offset: number;
  size: number;
  flow: Flow;
  /** The fixed address that it reads, writes or computes, as in `lea rax, [rip + 8]`. */
  memory: Address | null;
  operation: Operation;
  /** The place in memory that it reads or writes, when it depends on registers. */
  access: (Operand & { width: number }) | null;
  /** The general registers that it changes, with one bit for each. */
  writes: number;
  writesMemory: boolean;
  /** It changes the result of the last comparison. */
  writesFlags: boolean;
  /** It uses if the last comparison was equal, as `je`, `sete` and `cmovne` do. */
  asksEqual: boolean;
}

export interface InstructionText { mnemonic: string; operands: string }
