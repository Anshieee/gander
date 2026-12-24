import { isElf, loadElf } from "./elf/index.ts";
import type { Image } from "./image/image.ts";

/** `bytes`: what the offsets of the mappings and of the debug sections count in. They are the ones of the file, or a copy with changes when the file needs a linker. */
export type LoadResult = { kind: "loaded"; image: Image; bytes: Uint8Array } | { kind: "unsupported"; reason: string };

export function loadImage(bytes: Uint8Array): LoadResult {
  return isElf(bytes) ? loadElf(bytes) : { kind: "unsupported", reason: "the file format is not known" };
}
