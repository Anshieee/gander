import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";

export type CallTarget =
  | { kind: "function"; address: Address }
  | { kind: "import"; import: Import }
  /** The program computes the address when it runs. */
  | { kind: "computed" }
  /** There is no code at the address. */
  | { kind: "outside"; address: Address };

export interface Call { from: Address; to: CallTarget }

/** Code that belongs together because the program goes from one part to the other. */
export interface CodeFunction {
  kind: "code";
  address: Address;
  /** The code that was reached, in order. A gap between two ranges was not reached. */
  ranges: readonly { address: Address; size: number }[];
  /** A jump to another function counts as a call. */
  calls: readonly Call[];
  /** Jumps whose targets are not known yet, such as those of a switch. Code can be missing after them. */
  computedJumps: readonly Address[];
  /** Places that the code reaches and that are not instructions. */
  invalid: readonly Address[];
}

/** A small piece of code from the linker that only jumps to an import. */
export interface ImportStub { kind: "importStub"; address: Address; size: number; import: Import }

export type DiscoveredFunction = CodeFunction | ImportStub;
