import type { Address } from "../../shared/index.ts";
import { sizeOfData } from "../data/dataRows.ts";
import type { OpenImage } from "../openImage.ts";

/** Somewhere the screen can go. */
export type Place =
  | { kind: "code"; function: Address; at: Address }
  /** `size`: how many bytes the thing at the address has. */
  | { kind: "data"; at: Address; size: number };

/** The place for an address. null: the image has nothing there. */
export function locate(open: OpenImage, at: Address): Place | null {
  const start = open.functions.startOf(at);
  if (start !== null) return { kind: "code", function: start, at };
  return open.memory.mappingOf(at) ? { kind: "data", at, size: sizeOfData(open, at) } : null;
}
