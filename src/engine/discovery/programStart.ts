import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { PathValues } from "./values.ts";

/** The register of the first argument. */
const RDI = 7;

/** The address of `main` in a call to `__libc_start_main`. A number there is a function, also when it does not look like one. */
export function mainOf({ name }: Import, values: PathValues): Address | null {
  if (name !== "__libc_start_main") return null;
  const main = values.register(RDI);
  return main.kind === "address" ? main.at : null;
}
