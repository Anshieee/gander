import type { GuardedCode, Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";

export type CallTarget =
  | { kind: "function"; address: Address }
  /** Code in the middle of a function, which two functions share. */
  | { kind: "insideFunction"; address: Address; function: Address }
  | { kind: "import"; import: Import }
  /** The program computes the address when it runs. */
  | { kind: "computed" }
  /** There is no code at the address. */
  | { kind: "outside"; address: Address };

/** A jump with one target for each case, most times through a table. */
export interface Switch {
  from: Address;
  /** null: the user gave the targets one by one. */
  table: Address | null;
  targets: readonly Address[];
  /** The value that goes to the first target. The next one goes to the second, and so on. null: the user gave the targets, and nothing says their values. */
  first: bigint | null;
  /** Where the other values go. null: there are none, or nothing says it. */
  otherwise: Address | null;
  /** "checked": the program compares the index. "inferred": the table ends where other data starts. "told": the user says it. */
  size: "checked" | "inferred" | "told";
}

export interface CodeRange { address: Address; size: number }

export interface Call { from: Address; to: CallTarget }

/** Code that belongs together because the program goes from one part to the other. */
export interface CodeFunction {
  kind: "code";
  address: Address;
  /** The code that was reached, in order: first from the start on, and then each of `parts`. A gap between two ranges was not reached. */
  ranges: readonly CodeRange[];
  /** Code that the compiler moved away from the rest because it runs rarely, in order. Each one goes until its last instruction. */
  parts: readonly CodeRange[];
  /** Other places inside where it can start running: after an exception, or after a jump from another function. */
  otherEntries: readonly Address[];
  /** The code whose calls go to one of those places after an exception, in order. */
  guarded: readonly GuardedCode[];
  /** A jump to another function counts as a call. */
  calls: readonly Call[];
  switches: readonly Switch[];
  /** Jumps whose targets are not known. Code can be missing after them. */
  computedJumps: readonly Address[];
  /** Places that the code reaches and that are not instructions. */
  invalid: readonly Address[];
}

/** What the code reaches through a place where the system writes an address. */
export type SlotTarget = Extract<CallTarget, { kind: "function" | "import" }>;

/** A small piece of code from the linker that only jumps to an import, or to a function that another library can replace. */
export interface Stub { kind: "stub"; address: Address; size: number; to: SlotTarget }

export type DiscoveredFunction = CodeFunction | Stub;
