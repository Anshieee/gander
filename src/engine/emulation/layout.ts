import type { Image } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";

/**
 * Where things are in the memory of an emulated program. Linux gives the same addresses to programs,
 * so no image is made for them, and the user can tell what an address is by how it starts.
 */

/** Where an image goes when it can move. At its own addresses, a null pointer would point to it. */
export const IMAGE = 0x5555_5555_0000n;

/** The memory that the user gives as arguments. Each one is alone, so going over its end stops the program. */
export const ARGUMENTS = 0x7e00_0000_0000n;
export const ARGUMENT_SPACING = 0x1_0000_0000n;
/** The argument that an address is of, also when it is before or after its memory. null: it is of none. */
export const argumentIndex = (at: bigint): number | null => (at >= ARGUMENTS && at < IMPORTS ? Number((at - ARGUMENTS) / ARGUMENT_SPACING) : null);
/**
 * What is in the bytes after an argument or memory of malloc, up to a multiple of 16. The memory starts at such
 * a multiple, so the function can write these bytes, and then they change.
 */
const AFTER = 0xa5;
export const bytesAfter = (size: number): Uint8Array => new Uint8Array(-size & 15).fill(AFTER);
/** The first of these bytes that changed. -1: none. */
export const findChangeAfter = (bytes: Uint8Array): number => bytes.findIndex((byte) => byte !== AFTER);

/** Nothing is here. Each import has some addresses, and using one stops the program. */
export const IMPORTS = 0x7f00_0000_0000n;
export const IMPORT_SPACING = 0x1_0000n;

/** The memory that malloc gives. */
export const HEAP = 0x7f80_0000_0000n;

/** What `fs` points to. The variables of the thread are before it, and what libc knows about the thread is after it. */
export const THREAD = 0x7ff0_0000_0000n;
export const THREAD_SIZE = 0x2000n;
/** More is a damaged file. */
export const MAX_THREAD_DATA = 0x400_0000n;

/** Where the copy of the thread variables starts. null: there are none. */
export const startOfThreadData = ({ threadData }: Pick<Image, "threadData">): Address | null => (
  threadData && threadData.distance > 0n && threadData.distance <= MAX_THREAD_DATA ? address(THREAD - threadData.distance) : null
);

/** The functions of libc that run for the ones that the program imports. */
export const LIBC = 0x7ff4_0000_0000n;
export const isInLibc = (at: bigint): boolean => at >= LIBC && at < GOROUTINE;

/** What gander needs. It is in the memory of the program, so it also goes back when the program does. */
export const OWN = address(THREAD + 0x1_0000n);
export const OWN_SIZE = 0x1000n;
/** Where the next memory of malloc goes. */
export const HEAP_END = OWN;

/** The goroutine of a function of Go. It is all zeros, so the function thinks that its stack never ends. */
export const GOROUTINE = 0x7ff8_0000_0000n;
export const GOROUTINE_SIZE = 0x1000n;

export const STACK = 0x7fff_0000_0000n;
export const STACK_SIZE = 0x80_0000n;

/** Nothing is here either. The function returns to this address. */
export const RETURN = address(0x7fff_ffff_0000n);

export const importAddress = (index: number): Address => address(IMPORTS + BigInt(index) * IMPORT_SPACING);
/** The index of the import that has an address. null: it is not of an import. */
export const importIndex = (at: Address): number | null => (at >= IMPORTS && at < HEAP ? Number((at - IMPORTS) / IMPORT_SPACING) : null);
