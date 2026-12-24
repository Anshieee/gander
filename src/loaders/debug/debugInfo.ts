import type { Address, Diagnostic } from "../../shared/index.ts";
import type { LineTable, SourceLine } from "./lineTable.ts";

export interface DebugFunction {
  /** With what is around it, as in `std::vector<int>::size`. */
  name: string | null;
  /** The function starts at the first one. The compiler can move cold parts away. */
  ranges: readonly { start: Address; size: bigint }[];
  declared: SourceLine | null;
}

/** What the compiler wrote about the program for debuggers. */
export interface DebugInfo {
  functions: readonly DebugFunction[];
  lines: LineTable;
  diagnostics: readonly Diagnostic[];
}
