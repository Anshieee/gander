import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";

/** Their real code needs what libc prepares when the program starts, and here nothing starts it. */
const NEED_START = ["malloc", "calloc", "realloc", "free", "__tls_get_addr"];

/**
 * The functions of the file that gander does itself, as if they were imports: a static program has its own `malloc`.
 * None when `start` is one of them, because then the user wants to see the real ones.
 */
export function replacedFunctions(open: OpenImage, start: Address): ReadonlyMap<Address, Import> {
  const replaced = new Map<Address, Import>();
  for (const name of NEED_START) {
    for (const at of open.names.find(name)) {
      if (open.functions.startOf(at) !== at || open.functions.at(at)?.kind !== "code") continue; // the stub of an import has its name
      replaced.set(at, { name, sourceName: name, kind: "function", optional: false, from: { kind: "any" }, slots: [] });
    }
  }
  return replaced.has(start) ? new Map() : replaced;
}
