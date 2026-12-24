import type { FileOffset } from "../../shared/index.ts";

/** A section with debug information, which is not in memory when the program runs. */
export interface DebugSection {
  /** The standard name, such as ".debug_info". */
  name: string;
  offset: FileOffset;
  /** The bytes in the file. */
  size: bigint;
  /** null: the bytes are not compressed. `size` is what they have after that. */
  compression: { format: "zlib" | "zstd"; size: bigint } | null;
}
