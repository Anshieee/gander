import type { Target } from "../../debugger/index.ts";
import type { Import } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { importAddress, LIBC } from "./layout.ts";
import type { OwnLibc } from "./ownLibc.ts";

/** Their real code needs what libc prepares when the program starts, and here nothing starts it. */
const NEED_START = ["malloc", "calloc", "realloc", "free", "memalign", "aligned_alloc", "posix_memalign", "__tls_get_addr"];

export interface HookQuestion {
  start: Address;
  /** The distance from the addresses of the file to those of the program. */
  base: bigint;
  /** What each function that chooses gives back. */
  chosen: ReadonlyMap<Address, Address>;
  /** What the program can ask for, in the order of `importAddress`. */
  imports: readonly Import[];
  libc: OwnLibc;
  /** The results that the user gives, by the name of the function. */
  results: ReadonlyMap<string, bigint>;
}

/** Says what happens at each function that does not run its own code. Gives those that are in the file, as if they were imports. */
export async function placeHooks(open: OpenImage, target: Target, { start, base, chosen, imports, libc, results }: HookQuestion): Promise<ReadonlyMap<Address, Import>> {
  const add = (at: Address, name: string, isInside: boolean) => {
    const own = libc.functions.get(name);
    return target.emulator.addHook(at, { name, result: results.get(name), otherwise: own && address(own + LIBC), isInside });
  };
  const replaced = new Map([...findOwn(open, start, chosen), ...functionsNamed(open, results.keys())]);
  const inFile = [...replaced].map(async ([at, { name }]) => (await add(address(at + base), name, true)) || replaced.delete(at));
  await Promise.all([...inFile, ...imports.map(({ name, kind }, i) => kind !== "data" && add(importAddress(i), name, false))]);
  return replaced;
}

/**
 * The functions of a static program that are of its libc. Without `start` and the ones that work with it, because then the user wants to see the real ones.
 * The code that a program chooses for the processor, such as a fast `strlen`, reads more than it needs, which would look like a bug.
 */
function findOwn(open: OpenImage, start: Address, chosen: ReadonlyMap<Address, Address>): Map<Address, Import> {
  const memory = functionsNamed(open, NEED_START);
  const names = new Map(open.image.symbols.filter(({ address }) => chosen.has(address) && address !== start).map(({ address, name }) => [chosen.get(address)!, asImport(name)]));
  names.delete(start);
  return new Map([...names, ...(memory.has(start) ? [] : memory)]);
}

/** The functions with code in the file that have these names. */
export function functionsNamed(open: OpenImage, names: Iterable<string>): Map<Address, Import> {
  const found = new Map<Address, Import>();
  for (const name of names) {
    for (const at of open.names.find(name)) {
      if (open.functions.startOf(at) === at && open.functions.at(at)?.kind === "code") found.set(at, asImport(name)); // the stub of an import has its name
    }
  }
  return found;
}

const asImport = (name: string): Import => ({ name, sourceName: name, kind: "function", optional: false, from: { kind: "any" }, slots: [] });
