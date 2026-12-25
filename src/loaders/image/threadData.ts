import type { Address } from "../../shared/index.ts";

/** The variables that each thread has its own copy of (`thread_local`). The system makes the copy from the bytes of the image. */
export interface ThreadData {
  /** The first values, in the image. The memory after them is zeros. */
  start: Address;
  initialized: bigint;
  size: bigint;
  /** From the start of the copy to the address that the thread register has, which is after it. */
  distance: bigint;
}

/** A place where the system writes how to get to a thread variable. */
export type ThreadSlot =
  /** `value`: from the address that the thread register has, or from the start of the copy, or the number of the image. */
  | { slot: Address; value: bigint }
  /** From the address that the thread register has to a variable of another library. */
  | { slot: Address; importName: string };
