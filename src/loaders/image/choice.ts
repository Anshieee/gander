import type { Address } from "../../shared/index.ts";

/** A place where the program or the system writes the address of a function that another one chooses, such as the best `memcpy` for the processor (IFUNC in ELF). */
export interface Choice { slot: Address; resolver: Address }
