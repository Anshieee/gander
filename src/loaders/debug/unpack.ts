import { inflateSync, zstdDecompressSync } from "node:zlib";
import type { DebugSection } from "../image/debugSection.ts";

/** The bytes of a section without the compression. It throws when they are damaged. */
export function unpack({ offset, size, compression }: DebugSection, bytes: Uint8Array): Uint8Array {
  const stored = bytes.subarray(Number(offset), Number(offset + size));
  if (!compression) return stored;
  // The limit stops a few bytes that say that they are gigabytes. It cannot be 0.
  const options = { maxOutputLength: Math.max(1, Number(compression.size)) };
  return compression.format === "zstd" ? zstdDecompressSync(stored, options) : inflateSync(stored, options);
}
