import type { Address } from "../../shared/index.ts";

/** Code that the file says belongs together: a function, or a part of one that the compiler moved away. */
export interface CodeExtent { start: Address; size: bigint }
