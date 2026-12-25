import { createInflate, createZstdDecompress, inflateSync, zstdDecompressSync } from "node:zlib";
import type { DebugSection } from "../image/debugSection.ts";

/** The bytes of a section without the compression. It throws when they are damaged. */
export function unpack({ offset, size, compression }: DebugSection, bytes: Uint8Array): Uint8Array {
  const stored = bytes.subarray(Number(offset), Number(offset + size));
  if (!compression) return stored;
  // The limit stops a few bytes that say that they are gigabytes. It cannot be 0.
  const options = { maxOutputLength: Math.max(1, Number(compression.size)) };
  return compression.format === "zstd" ? zstdDecompressSync(stored, options) : inflateSync(stored, options);
}

const PART_SIZE = 2 ** 20;

/** How many bytes `unpackInParts` gives. A damaged file can end before a section does. */
export const unpackedSize = ({ offset, size, compression }: DebugSection, bytes: Uint8Array) => (compression ? Number(compression.size) : bytes.subarray(Number(offset), Number(offset + size)).length);

/** Like `unpack`, for a section that can have gigabytes: only a part of it is in memory at a time. */
export async function* unpackInParts({ offset, size, compression }: DebugSection, bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  const stored = bytes.subarray(Number(offset), Number(offset + size));
  if (!compression) return yield stored;
  const unpacking = compression.format === "zstd" ? createZstdDecompress({ chunkSize: PART_SIZE }) : createInflate({ chunkSize: PART_SIZE });
  unpacking.end(stored);
  let left = Number(compression.size);
  for await (const part of unpacking as AsyncIterable<Uint8Array>) {
    left -= part.length;
    if (left < 0) break;
    yield part;
  }
  if (left !== 0) throw new Error(`they do not have the ${compression.size} bytes that the file says`);
}
