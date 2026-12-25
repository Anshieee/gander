import type { Address } from "../../shared/index.ts";

/**
 * Data of another library that the image has its own place for, such as `stdout` in a program that cannot move.
 * The system copies the first value there, and then everybody uses this place, also the library.
 */
export interface Copy { at: Address; name: string; size: bigint }
