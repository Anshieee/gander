import type { HeapBlock } from "../../debugger/index.ts";
import type { Address } from "../../shared/index.ts";

/** Where an address is for a block of `malloc`: `right after the 5 bytes that malloc gave`. null: it is inside, and the program can use it. */
export function blockText({ at: start, size, isFree }: HeapBlock, at: Address): string | null {
  const what = `the ${countText(size)} that malloc gave`;
  if (at < start) return `${countText(start - at)} before ${what}`;
  const after = at - start - size;
  if (after < 0n) return isFree ? `in ${countText(size)} that are free already` : null;
  return `${after === 0n ? "right" : countText(after)} after ${what}${isFree ? " and that are free already" : ""}`;
}

export const countText = (count: bigint) => `${count} byte${count === 1n ? "" : "s"}`;
