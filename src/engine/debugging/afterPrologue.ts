import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { isAlwaysOnStack } from "../run/callVariables.ts";

/**
 * Where a function has its arguments in the place that the debug information says. Without optimization the first
 * instructions write them on the stack, and before that the place has old bytes. gdb stops there for `break function` too.
 */
export function afterPrologue({ debug, debugFunctions }: OpenImage, start: Address): Address {
  const found = debugFunctions.get(start);
  if (!found?.parameters.some(isAlwaysOnStack)) return start;
  const next = debug.lines.nextAfter(start);
  return next !== null && next < start + found.ranges[0]!.size ? next : start;
}
