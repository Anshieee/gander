import type { Image } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Functions } from "../discovery/functions.ts";
import type { Memory } from "../memory.ts";
import type { PointerIndex } from "../uses/pointerIndex.ts";
import { type ClassInfo, namesOfClasses, readClasses } from "./readClasses.ts";

/** The classes of C++ in an image. There are none until `Functions.discover` ends, because their tables are only known by the functions in them. */
export class Classes {
  private known: { classes: readonly ClassInfo[]; names: ReadonlyMap<Address, string>; byName: ReadonlyMap<string, readonly Address[]> } | null = null;

  constructor(private readonly image: Image, private readonly memory: Memory, private readonly pointers: PointerIndex, private readonly functions: Functions) {}

  get all(): readonly ClassInfo[] {
    return this.read()?.classes ?? [];
  }

  /** The name that a class gives to an address, such as `vtable for Shape`. */
  nameAt(at: Address): string | null {
    return this.read()?.names.get(at) ?? null;
  }

  /** The names that classes give, with the addresses of each one. */
  get byName(): ReadonlyMap<string, readonly Address[]> {
    return this.read()?.byName ?? new Map();
  }

  private read() {
    if (this.known !== null || this.functions.result === null) return this.known;
    const classes = readClasses(this.image, this.memory, this.pointers, this.functions);
    const names = namesOfClasses(classes);
    const byName = Map.groupBy(names.keys(), (at) => names.get(at)!);
    return (this.known = { classes, names, byName });
  }
}
