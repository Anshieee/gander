import type { Address, Diagnostic } from "../../shared/index.ts";
import type { CallSites } from "./callSites.ts";
import type { LineTable, SourceLine } from "./lineTable.ts";
import type { TypeId, TypeTable } from "./types.ts";
import type { DebugVariable } from "./variables.ts";

export interface DebugFunction {
  /** With what is around it, as in `std::vector<int>::size`. */
  name: string | null;
  /** The function starts at the first one. The compiler can move cold parts away. */
  ranges: readonly { start: Address; size: bigint }[];
  declared: SourceLine | null;
  /** null: nothing, or several values, which are in `results`. */
  returns: TypeId | null;
  /** What a function of Go gives back. It can be several values, with names. The other languages have none here. */
  results: readonly DebugVariable[];
  parameters: readonly DebugVariable[];
  /** It takes more parameters after these, like printf. */
  variadic: boolean;
  /** Without the variables of functions that the compiler copied into this one. */
  locals: readonly DebugVariable[];
}

/** A .dwo file, where the compiler wrote it. */
export interface SplitFile { folder: string; name: string }

/** What the compiler wrote about the program for debuggers. */
export interface DebugInfo {
  functions: readonly DebugFunction[];
  lines: LineTable;
  calls: CallSites;
  types: TypeTable;
  globals: readonly DebugVariable[];
  /** The .dwo files with the rest of the debug information, that `readDebugInfo` did not have. */
  missingFiles: readonly SplitFile[];
  diagnostics: readonly Diagnostic[];
}
