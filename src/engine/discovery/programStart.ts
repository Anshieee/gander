import type { Import } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { PathValues } from "./values.ts";
import type { Walk } from "./walk.ts";

const RDX = 2;
/** The registers of the first two arguments. */
const RSI = 6;
const RDI = 7;
const R9 = 9;
/** musl uses the most: `_start`, `_start_c`, and `__dls2` when the program can move. */
const MAX_STEPS = 3;

/**
 * The address of `main` in a call or a jump to `__libc_start_main`. The code can have it, or read it from a table.
 * null: `main` is not there. A number there is a function, also when it does not look like one.
 */
export function mainOf(called: Import | null, values: PathValues, memory: Memory): Address | null {
  if (called?.name !== "__libc_start_main" && !startsLibc(values)) return null;
  const main = values.register(RDI);
  if (main.kind === "address") return main.at;
  const slot = values.placeWith(main);
  return slot?.base === null ? memory.readPointer(address(slot.displacement)) : null;
}

/**
 * The other arguments are those of `__libc_start_main`, which has no name in a static program, and another one in uClibc. The system starts a program with
 * a function to call at the end in rdx, and with rsp at the number of arguments. glibc and uClibc give the first one in r9.
 * musl gives rsp to a function in C, which reads the number of arguments from there.
 * Other functions can do the same by chance, so this only means something in the code that `findMain` follows.
 */
function startsLibc(values: PathValues): boolean {
  if (values.givenIn(values.register(R9)) === RDX) return true;
  const count = values.placeWith(values.register(RSI));
  return count !== null && count.base !== null && count.displacement === 0n && [RDI, RSI].includes(values.givenIn(count.base)!);
}

/** Finds `main` from the entry of the program. It follows the functions that have only one other function to go to. */
export function findMain(entry: Address | null, code: Code, walkOf: (start: number) => Walk | null): Address | null {
  let at = entry;
  for (let step = 0; step < MAX_STEPS && at !== null; step++) {
    const start = code.positionOf(at);
    const walk = start === null ? null : walkOf(start);
    if (!walk || walk.main !== null) return walk?.main ?? null;
    const next = new Set(walk.exits.map(({ to }) => to));
    at = next.size === 1 ? [...next][0]! : null;
  }
  return null;
}
