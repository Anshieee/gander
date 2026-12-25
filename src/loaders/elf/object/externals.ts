import { type Address, address } from "../../../shared/index.ts";
import type { EncodedImport } from "../../image/import.ts";
import type { Pointer } from "../../image/pointer.ts";
import { type ElfSection, SectionType } from "../sections.ts";
import { type Segment, SegmentType } from "../segments.ts";
import { type ElfSymbol, isUndefined, isWeak } from "../symbols.ts";
import { alignUp } from "./layout.ts";
import type { SymbolUse } from "./uses.ts";

const SLOT_SIZE = 8n;
const STUB_SIZE = 8;
/** Of a variable of another file, whose size this file does not say. */
const UNKNOWN_SIZE = 16n;
const LARGEST_ADDEND = 0x10000n;

/** What `linkObject` adds after the sections, in the way of a linker: stubs for calls, slots for addresses, and room for variables. */
export class Externals {
  readonly slots = new Map<number, Address>();
  /** Where an undefined symbol is. */
  readonly places = new Map<number, Address>();
  readonly segments: Segment[] = [];
  /** Their names have parentheses, because the file does not have them. */
  readonly sections: ElfSection[] = [];
  readonly stubs: Uint8Array;

  /** `offset`: where the bytes of the stubs will be. */
  constructor(private readonly symbols: readonly ElfSymbol[], uses: ReadonlyMap<number, SymbolUse>, end: bigint, offset: bigint) {
    const indexes = [...uses.keys()];
    const called = indexes.filter((index) => uses.get(index)!.isCalled && isUndefined(symbols[index]!));
    const slotted = new Set([...called, ...indexes.filter((index) => uses.get(index)!.needsSlot)]);
    const stubs = end;
    const slots = alignUp(stubs + BigInt(called.length * STUB_SIZE), 0x1000n);
    for (const index of slotted) this.slots.set(index, address(slots + BigInt(this.slots.size) * SLOT_SIZE));

    this.stubs = new Uint8Array(called.length * STUB_SIZE).fill(0x90);
    const view = new DataView(this.stubs.buffer);
    for (const [i, index] of called.entries()) {
      const at = stubs + BigInt(i * STUB_SIZE);
      this.places.set(index, address(at));
      view.setUint16(i * STUB_SIZE, 0xff25); // jmp [rip + distance]
      view.setInt32(i * STUB_SIZE + 2, Number(this.slots.get(index)! - at - 6n), true);
    }
    const variables = alignUp(slots + BigInt(this.slots.size) * SLOT_SIZE, 0x1000n);
    let next = variables;
    for (const index of indexes) {
      const { needsPlace, lastByte } = uses.get(index)!;
      if (!needsPlace || this.places.has(index) || !isUndefined(symbols[index]!)) continue;
      this.places.set(index, address(next));
      next += alignUp(UNKNOWN_SIZE + (lastByte > 0n && lastByte < LARGEST_ADDEND ? lastByte : 0n), 16n);
    }
    this.add("(stubs)", 5, stubs, BigInt(this.stubs.length), offset);
    this.add("(slots)", 6, slots, BigInt(this.slots.size) * SLOT_SIZE, null);
    this.add("(variables of other files)", 6, variables, next - variables, null);
  }

  private add(name: string, permissions: number, start: bigint, size: bigint, offset: bigint | null): void {
    if (size === 0n) return;
    this.segments.push({ type: SegmentType.load, flags: permissions, address: start, memorySize: size, offset: offset ?? 0n, fileSize: offset === null ? 0n : size, alignment: 16n });
    this.sections.push({ name, type: SectionType.noBytes, flags: permissions & 1 ? 6n : 3n, address: start, offset: 0n, size, link: 0, info: 0, alignment: 16n });
  }

  /** `inData`: the places in the data that have the address of a symbol of another file. */
  imports(uses: ReadonlyMap<number, SymbolUse>, inData: ReadonlyMap<number, readonly Address[]>): EncodedImport[] {
    return this.symbols.flatMap((symbol, index): EncodedImport[] => {
      if (index === 0 || !isUndefined(symbol) || symbol.name === "") return [];
      const slot = this.slots.get(index);
      return [{
        name: symbol.name, kind: uses.get(index)?.isCalled ? "function" : "unknown", optional: isWeak(symbol), from: { kind: "any" },
        slots: [...(slot === undefined ? [] : [slot]), ...(inData.get(index) ?? [])],
      }];
    });
  }

  /** The slots of symbols that this file has. */
  pointers(addressOf: (symbol: number) => bigint | null): Pointer[] {
    return [...this.slots].flatMap(([index, at]) => {
      const to = isUndefined(this.symbols[index]!) ? null : addressOf(index);
      return to === null ? [] : [{ at, to: address(to), slot: true }];
    });
  }
}
