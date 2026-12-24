import type { Pointer } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";

const POINTER_SIZE = 8;

/** The pointers in the data to some ranges, given as offsets in the image. */
export function* findPointersTo({ image, memory }: OpenImage, ranges: readonly { start: number; size: number }[]): Generator<Pointer, void> {
  const wanted = ranges.map(({ start, size }) => ({ start: memory.addressOf(start), end: memory.addressOf(start + size) }));
  const isWanted = (to: Address) => wanted.some(({ start, end }) => to >= start && to < end);
  for (const { at, to } of image.pointers) if (isWanted(to)) yield { at, to };
  if (!image.fixedAddress) return;

  // Nothing marks the pointers of an image that never moves, so this reads all the aligned values.
  const highs = new Set(wanted.flatMap(({ start, end }) => [Number(start >> 32n), Number((end - 1n) >> 32n)]));
  for (const { address: start, source, permissions } of image.mappings) {
    if (permissions.execute || !source) continue;
    const bytes = memory.read(start, Number(source.size));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = Number(-start & 7n); i + POINTER_SIZE <= bytes.length; i += POINTER_SIZE) {
      if (!highs.has(view.getUint32(i + 4, true))) continue; // much faster than reading a bigint
      const to = address(view.getBigUint64(i, true));
      const at = address(start + BigInt(i));
      if (isWanted(to) && !memory.isFileTable(at)) yield { at, to };
    }
  }
}
