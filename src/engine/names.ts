import type { DebugInfo, ImageSymbol } from "../loaders/index.ts";
import { type Address, address } from "../shared/index.ts";
import type { DiscoveredFunction } from "./discovery/function.ts";

const PREFERENCE = { global: 0, weak: 1, local: 2 };

/** The names of addresses, and the addresses of names. */
export class Names {
  private readonly byAddress = new Map<Address, string>();
  private readonly byName = new Map<string, Address[]>();

  constructor(debug: DebugInfo, symbols: readonly ImageSymbol[], functions: readonly DiscoveredFunction[]) {
    for (const { name, ranges } of debug.functions) if (name !== null) this.add(name, ranges[0]!.start);
    for (const { name, places: [first] } of debug.globals) if (name !== null && first?.place.kind === "address") this.add(name, first.place.address);
    for (const { name, address } of [...symbols].sort((a, b) => PREFERENCE[a.binding] - PREFERENCE[b.binding])) this.add(name, address);
    for (const entry of functions) if (entry.kind === "importStub") this.add(entry.import.name, entry.address);
  }

  /**
   * The name that the file gives to an address. The name in the source comes first, as in `Shape::area`,
   * and then the one of a global symbol.
   */
  at(at: Address): string | null {
    return this.byAddress.get(at) ?? null;
  }

  /** The name of a function to show. One without a name gets its address, as in sub_401000. */
  ofFunction(at: Address): string {
    return this.at(at) ?? `sub_${at.toString(16)}`;
  }

  /** The addresses that text such as `main`, `0x401000` or `sub_401000` can mean. */
  find(text: string): Address[] {
    const named = this.byName.get(text);
    if (named) return named;
    const number = /^(?:0x|sub_)([0-9a-f]+)$/i.exec(text);
    return number ? [address(BigInt(`0x${number[1]}`))] : [];
  }

  private add(name: string, at: Address): void {
    if (!this.byAddress.has(at)) this.byAddress.set(at, name);
    const known = this.byName.get(name);
    if (!known) this.byName.set(name, [at]);
    else if (!known.includes(at)) known.push(at);
  }
}
