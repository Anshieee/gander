import type { Address } from "../../shared/index.ts";
import type { Typed } from "./typed.ts";

/** How the program gets a value. It is what the type of the value can come from. */
export type Source =
  | { kind: "unknown" }
  /** `rsp` at the start of the function, plus an offset. */
  | { kind: "stackAddress"; offset: number }
  /** What was at a place of the stack that the code did not write itself. */
  | { kind: "stackSlot"; offset: number }
  | { kind: "globalAddress"; at: Address }
  | { kind: "global"; at: Address; width: number }
  /** `scaled`: the program also adds an index times this number. */
  | { kind: "load"; base: Node; offset: number; scaled: number | null; width: number }
  | { kind: "address"; base: Node; offset: number; scaled: number | null }
  /** One of several values, that come from different paths. */
  | { kind: "oneOf"; values: Set<Node> };

/** A value of the program. A copy of it is the same node, so what we learn about one is true for all. */
export interface Node {
  source: Source;
  /** What the functions that take or return it say, in the order of the code. */
  claims: Typed[];
  /** The variable that has it, from the debug information. */
  name: string | null;
  declared: Typed | null;
  /** The first place of the stack that the code reads it from. */
  slot: number | null;
  /** null: not known. */
  type: Typed | null;
  /** The type of what is at the address, when the value is one. It can be known without a type for the address. */
  target: Typed | null;
}

export const createNode = (source: Source = { kind: "unknown" }): Node => ({ source, claims: [], name: null, declared: null, slot: null, type: null, target: null });
