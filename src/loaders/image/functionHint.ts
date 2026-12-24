import type { Address } from "../../shared/index.ts";

/**
 * "resolver": it chooses which function an import stub calls.
 * "unwindTable" can also point to a part of a function, such as the cold part that the compiler
 * moved away, or to the import stubs.
 */
export type FunctionHintOrigin = "entry" | "symbol" | "unwindTable" | "initializer" | "finalizer" | "resolver";

/** An address that the file says is the start of a function. */
export interface FunctionHint { address: Address; origin: FunctionHintOrigin }
