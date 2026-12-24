import type { Address } from "../../shared/index.ts";
import type { CodeRange } from "../discovery/function.ts";

/** More than any address. */
const AFTER_ADDRESSES = 2n ** 64n;

/** Before the first row of a listing and after the last one. An object file can have a part at the address 0. */
export const ENDS_OF_LISTING = { first: -1n, last: 2n * AFTER_ADDRESSES };

/**
 * A number that grows from row to row in the listing of a function. The address does not, because the parts that the compiler
 * moved away are at the end of the listing, and most of them have a lower address than the function.
 */
export const orderInListing = (parts: readonly CodeRange[], at: bigint): bigint =>
  parts.some(({ address, size }) => at >= address && at < address + BigInt(size)) ? at + AFTER_ADDRESSES : at;

/** The place in the list of the row with the code at an address, or of the closest one before it. -1: all rows come after it. */
export function findRow(rows: readonly { address: Address }[], parts: readonly CodeRange[], at: bigint): number {
  const wanted = orderInListing(parts, at);
  return rows.findLastIndex(({ address }) => orderInListing(parts, address) <= wanted);
}
