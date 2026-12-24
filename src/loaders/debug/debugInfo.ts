import type { Address, Diagnostic } from "../../shared/index.ts";
import type { LineTable, SourceLine } from "./lineTable.ts";
import type { TypeId, TypeTable } from "./types.ts";
import type { DebugVariable } from "./variables.ts";

export interface DebugFunction {
  /** With what is around it, as in `std::vector<int>::size`. */
  name: string | null;
  /** The function starts at the first one. The compiler can move cold parts away. */
  ranges: readonly { start: Address; size: bigint }[];
  declared: SourceLine | null;
  /** null: nothing. */
  returns: TypeId | null;
  parameters: readonly DebugVariable[];
  /** It takes more parameters after these, like printf. */
  variadic: boolean;
  /** Without the variables of functions that the compiler copied into this one. */
  locals: readonly DebugVariable[];
}

/** What the compiler wrote about the program for debuggers. */
export interface DebugInfo {
  functions: readonly DebugFunction[];
  lines: LineTable;
  types: TypeTable;
  globals: readonly DebugVariable[];
  diagnostics: readonly Diagnostic[];
}
