import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Memory } from "../memory.ts";
import type { PathValues } from "./values.ts";

/** The register of the first argument. */
const RDI = 7;

/** The address of `main` in a call to `__libc_start_main`. The code can have it, or read it from a table. A number there is a function, also when it does not look like one. */
export function mainOf({ name }: Import, values: PathValues, memory: Memory): Address | null {
  if (name !== "__libc_start_main") return null;
  const main = values.register(RDI);
  if (main.kind === "address") return main.at;
  const slot = values.addressWith(main);
  return slot === null ? null : memory.readPointer(slot);
}
