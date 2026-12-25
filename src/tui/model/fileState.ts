import type { Place, Progress } from "../../engine/index.ts";
import type { Diagnostic } from "../../shared/index.ts";

/** What the engine did with a file. */
export type FileState =
  | { kind: "opening" }
  | { kind: "failed"; problem: string }
  /** `start`: the entry point. null: the file has nothing in memory. `refusal`: why its edits cannot change, when it is not in the project. */
  | { kind: "open"; refusal: string | null; start: Place | null; diagnostics: readonly Diagnostic[]; progress: Progress };
