import type { DebugInfo, ImageSymbol } from "../loaders/index.ts";
import { type Address, address } from "../shared/index.ts";
import type { Functions } from "./discovery/functions.ts";

const PREFERENCE = { global: 0, weak: 1, local: 2 };

/** The names of addresses, and the addresses of names. */
export class Names {
  private readonly byAddress = new Map<Address, string>();
  private readonly sizes = new Map<Address, number>();
  private readonly byName = new Map<string, Address[]>();

  constructor(debug: DebugInfo, symbols: readonly ImageSymbol[], private readonly functions: Functions) {
    for (const { name, ranges } of debug.functions) if (name !== null) this.add(name, ranges[0]!.start);
    for (const { name, places: [first] } of debug.globals) if (name !== null && first?.place.kind === "address") this.add(name, first.place.address);
    for (const { name, address } of [...symbols].sort((a, b) => PREFERENCE[a.binding] - PREFERENCE[b.binding])) this.add(name, address);
    for (const { address, size } of symbols) if (size > 0n) this.sizes.set(address, Number(size));
  }

  /**
   * The name that the file gives to an address. The name in the source comes first, as in `Shape::area`,
   * and then the one of a global symbol. A stub has the name of its import.
   */
  at(at: Address): string | null {
    return this.byAddress.get(at) ?? this.functions.importAt(at)?.name ?? null;
  }

  /** How many bytes the file says that the thing at an address has. */
  sizeAt(at: Address): number | null {
    return this.sizes.get(at) ?? null;
  }

  /** The name of a function to show. One without a name gets its address, as in sub_401000. */
  ofFunction(at: Address): string {
    return this.at(at) ?? `sub_${at.toString(16)}`;
  }

  /** The addresses that text such as `main`, `0x401000` or `sub_401000` can mean. */
  find(text: string): Address[] {
    const named = this.byName.get(text) ?? [];
    const stubs = this.functions.stubs().find(([name]) => name === text)?.[1] ?? [];
    if (named.length + stubs.length > 0) return [...new Set([...named, ...stubs])];
    const number = /^(?:0x|sub_)([0-9a-f]+)$/i.exec(text);
    return number ? [address(BigInt(`0x${number[1]}`))] : [];
  }

  /** All names, with the addresses of each one. */
  *all(): Generator<[name: string, addresses: readonly Address[]], void> {
    yield* this.byName;
    yield* this.functions.stubs();
  }

  private add(name: string, at: Address): void {
    if (!this.byAddress.has(at)) this.byAddress.set(at, name);
    const known = this.byName.get(name);
    if (!known) this.byName.set(name, [at]);
    else if (!known.includes(at)) known.push(at);
  }
}
