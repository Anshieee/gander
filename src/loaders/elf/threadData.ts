import { address } from "../../shared/index.ts";
import type { ThreadData, ThreadSlot } from "../image/threadData.ts";
import type { ElfRelocation } from "./details.ts";
import { type Segment, SegmentType } from "./segments.ts";
import { type ElfSymbol, isUndefined } from "./symbols.ts";

/** The relocations of x86-64 for thread variables: the number of the image, the offset in it, and the distance from `fs`. */
const MODULE = 16, OFFSET = 17, DISTANCE = 18;
/** The number that this image gets when it is alone. */
const ALONE = 1n;

export function readThreadData(segments: readonly Segment[]): ThreadData | null {
  const segment = segments.find(({ type }) => type === SegmentType.threadData);
  if (!segment) return null;
  const { address: start, memorySize: size, fileSize, alignment } = segment;
  // The copy has the same place inside of its alignment as in the image, and it ends at `fs` or before.
  const distance = size + (BigInt.asUintN(64, -start - size) & (alignment > 0n ? alignment - 1n : 0n));
  return { start: address(start), initialized: fileSize < size ? fileSize : size, size, distance };
}

export function describeThreadSlots(data: ThreadData | null, symbols: readonly ElfSymbol[], relocations: readonly ElfRelocation[]): ThreadSlot[] {
  return relocations.flatMap(({ address: slot, type, symbol: index, addend }): ThreadSlot[] => {
    if (type !== MODULE && type !== OFFSET && type !== DISTANCE) return [];
    const symbol = symbols[index];
    if (index !== 0 && symbol && isUndefined(symbol)) return type === DISTANCE ? [{ slot, importName: symbol.name }] : [];
    if (type === MODULE) return [{ slot, value: ALONE }];
    const offset = (index === 0 ? 0n : (symbol?.value ?? 0n)) + addend;
    return [{ slot, value: type === OFFSET ? offset : offset - (data?.distance ?? 0n) }];
  });
}
