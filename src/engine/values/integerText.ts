import { hex } from "../../shared/index.ts";

/** Sizes and masks are easier to read in hexadecimal, and small numbers are the same in both. */
export const integerText = (value: bigint) => (value < 10n ? String(value) : hex(value));
