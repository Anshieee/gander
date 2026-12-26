import type { CodeFunction } from "../discovery/function.ts";

/** In bytes. To follow the values of more code takes half a second or more, and the screen would wait. */
const MAX_CODE = 100_000;

export const hasTooMuchCode = ({ ranges }: CodeFunction): boolean => ranges.reduce((sum, { size }) => sum + size, 0) > MAX_CODE;
