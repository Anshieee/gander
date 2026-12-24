import type { Address } from "../../shared/index.ts";
import type { TypeId } from "./types.ts";

export type Place =
  | { kind: "address"; address: Address }
  | { kind: "register"; register: string }
  /** In memory, at a register plus an offset. */
  | { kind: "memory"; register: string; offset: bigint }
  /** In memory, counted from the value of rsp before the call to the function. */
  | { kind: "callFrame"; offset: bigint }
  /** The variable has no place, because its value is always this one. */
  | { kind: "constant"; value: bigint }
  /** The variable has no place, but its value is the one that a register had when the function started. */
  | { kind: "entryValue"; register: string }
  /** The compiler took away the parameter, but the caller still says what it would have given. `parameter`: its number in `CallSites`. */
  | { kind: "removedParameter"; parameter: number }
  /** The value itself is in the debug information. */
  | { kind: "bytes"; bytes: Uint8Array }
  /** An expression of DWARF gives the address of the variable, or its value. */
  | { kind: "computed"; expression: Uint8Array; isValue: boolean }
  /** Each part is in another place, from the first byte. null: the compiler removed that part. */
  | { kind: "pieces"; pieces: readonly { size: number; place: Place | null }[] }
  /** A place that gander does not describe, such as a pointer to a variable that the compiler removed. */
  | { kind: "other" };

export interface DebugVariable {
  name: string | null;
  type: TypeId | null;
  /**
   * Where it is, for each range of code. A range of null is all the code of the function. Without any
   * place, the compiler removed the variable.
   */
  places: readonly { range: { start: Address; end: Address } | null; place: Place }[];
  /** The code of the block with braces that has the variable. null: all the function has it, or it is a global one. */
  scope: readonly { start: Address; end: Address }[] | null;
}
