import type { Address } from "../../shared/index.ts";

/**
 * A place where the system writes the address of something in the same image when it loads it.
 * The bytes in the file can be zeros.
 */
export interface Pointer {
  at: Address;
  to: Address;
  /** The place is only for the code to reach a symbol, as in the `.got` of an ELF file. The program never changes it. */
  slot: boolean;
}
