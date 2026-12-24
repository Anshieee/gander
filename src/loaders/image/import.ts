import type { Address } from "../../shared/index.ts";

export type ImportLibrary =
  | { kind: "named"; library: string; version: string }
  /** The file does not say which library has it. */
  | { kind: "any" };

/** Something the image takes from another library. */
export interface Import {
  name: string;
  kind: "function" | "data" | "unknown";
  /** The program can run without it. */
  optional: boolean;
  from: ImportLibrary;
  /** The places where the system writes the address of the import. */
  slots: readonly Address[];
}
