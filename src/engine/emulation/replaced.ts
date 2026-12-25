import type { Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";

/** Their real code needs what libc prepares when the program starts, and here nothing starts it. */
const NEED_START = ["malloc", "calloc", "realloc", "free", "memalign", "aligned_alloc", "posix_memalign", "__tls_get_addr"];

/**
 * The functions of the file that do not run, as if they were imports. gander does some itself, because a static program has its own `malloc`.
 * None of those when `start` is one of them, because then the user wants to see the real ones. `given`: those that the user gives a result for.
 */
export function replacedFunctions(open: OpenImage, start: Address, given: Iterable<string>): ReadonlyMap<Address, Import> {
  const own = functionsNamed(open, NEED_START);
  return new Map([...(own.has(start) ? [] : own), ...functionsNamed(open, given)]);
}

/** The functions with code in the file that have these names. */
export function functionsNamed(open: OpenImage, names: Iterable<string>): Map<Address, Import> {
  const found = new Map<Address, Import>();
  for (const name of names) {
    for (const at of open.names.find(name)) {
      if (open.functions.startOf(at) !== at || open.functions.at(at)?.kind !== "code") continue; // the stub of an import has its name
      found.set(at, { name, sourceName: name, kind: "function", optional: false, from: { kind: "any" }, slots: [] });
    }
  }
  return found;
}
