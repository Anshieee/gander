import type { DebugInfo, Image } from "../loaders/index.ts";
import { type Address, address } from "../shared/index.ts";
import type { Edits } from "./edits/edits.ts";
import type { Functions } from "./discovery/functions.ts";

const PREFERENCE = { global: 0, weak: 1, local: 2 };

/** The names of addresses, and the addresses of names. */
export class Names {
  private readonly byAddress = new Map<Address, string>();
  private readonly sizes = new Map<Address, number>();
  private readonly byName = new Map<string, Address[]>();

  /** The places of the addresses of imports. */
  private readonly slots = new Map<string, readonly Address[]>();

  constructor(debug: DebugInfo, { symbols, imports }: Pick<Image, "symbols" | "imports">, private readonly functions: Functions, private readonly edits: Edits) {
    for (const { name, ranges } of debug.functions) if (name !== null) this.add(name, ranges[0]!.start);
    for (const { name, places: [first] } of debug.globals) if (name !== null && first?.place.kind === "address") this.add(name, first.place.address);
    for (const { name, address } of [...symbols].sort((a, b) => PREFERENCE[a.binding] - PREFERENCE[b.binding])) this.add(name, address);
    for (const { address, size } of symbols) if (size > 0n) this.sizes.set(address, Number(size));
    for (const { name, slots } of imports) if (slots.length > 0) this.slots.set(name, slots);
  }

  /**
   * The name of an address. The one that the user or an agent gave comes first, then the name in the source,
   * as in `Shape::area`, and then the one of a global symbol. A stub has the name of what it jumps to.
   */
  at(at: Address): string | null {
    const real = this.functions.realStart(at);
    return this.given(real) ?? this.byAddress.get(real) ?? (this.functions.importAt(at) ?? this.functions.importInSlot(at))?.name ?? null;
  }

  /** The name that the user or an agent gave to an address. */
  given(at: Address): string | null {
    return this.edits.names.get(at)?.value ?? null;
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
    const named = [...this.givenTo(text), ...(this.byName.get(text) ?? [])];
    // The code can call an import without a stub, and then only the place of its address is known.
    const stubs = this.functions.stubs().find(([name]) => name === text)?.[1] ?? (named.length > 0 ? [] : this.slots.get(text)?.slice(0, 1) ?? []);
    if (named.length + stubs.length > 0) return [...new Set([...named, ...stubs])];
    const number = /^(?:0x|sub_)([0-9a-f]+)$/i.exec(text);
    return number ? [address(BigInt(`0x${number[1]}`))] : [];
  }

  /** All names, with the addresses of each one. */
  *all(): Generator<[name: string, addresses: readonly Address[]], void> {
    for (const { value, address } of this.edits.names.values()) yield [value!, [address]];
    yield* this.byName;
    const stubs = new Map(this.functions.stubs());
    yield* stubs;
    for (const [name, slots] of this.slots) if (!stubs.has(name) && !this.byName.has(name)) yield [name, slots.slice(0, 1)];
  }

  private givenTo(name: string): Address[] {
    return Array.from(this.edits.names.values()).filter(({ value }) => value === name).map(({ address }) => address);
  }

  private add(name: string, at: Address): void {
    if (!this.byAddress.has(at)) this.byAddress.set(at, name);
    const known = this.byName.get(name);
    if (!known) this.byName.set(name, [at]);
    else if (!known.includes(at)) known.push(at);
  }
}
