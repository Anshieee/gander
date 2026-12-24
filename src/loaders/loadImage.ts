import { isElf, loadElf } from "./elf/index.ts";
import type { Image } from "./image/image.ts";

export type LoadResult = { kind: "loaded"; image: Image } | { kind: "unsupported"; reason: string };

export function loadImage(bytes: Uint8Array): LoadResult {
  return isElf(bytes) ? loadElf(bytes) : { kind: "unsupported", reason: "the file format is not known" };
}
