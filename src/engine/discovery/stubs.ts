import type { Image } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { SlotTarget, Stub } from "./function.ts";

/** endbr64: a mark for indirect jumps that does nothing here. */
const ENDBR64 = "f30f1efa";

type FoundStub = Pick<Stub, "to" | "size">;

/** Knows what a piece of code reaches through a stub or a slot. */
export class StubFinder {
  private readonly bySlot: ReadonlyMap<Address, SlotTarget>;
  private readonly stubs = new Map<number, FoundStub | null>();
  private readonly ofImports = new Map<string, number[]>();
  private readonly ofFunctions = new Map<Address, number[]>();

  constructor(private readonly code: Code, { imports, pointers }: Image) {
    this.bySlot = new Map<Address, SlotTarget>([
      ...pointers.filter(({ to, slot }) => slot && code.positionOf(to) !== null).map(({ at, to }) => [at, { kind: "function", address: to }] as const),
      ...imports.flatMap((entry) => entry.slots.map((slot) => [slot, { kind: "import", import: entry }] as const)),
    ]);
  }

  /** What a call reaches, through a stub or through the place where the system writes its address. */
  reachedBy(to: Address | null, slot: Address | null): SlotTarget | undefined {
    const position = to === null ? null : this.code.positionOf(to);
    if (position !== null) return this.stubAt(position)?.to;
    return slot === null ? undefined : this.bySlot.get(slot);
  }

  /** The stub at a position, if the code there only jumps through a slot. */
  stubAt(position: number): FoundStub | null {
    let stub = this.stubs.get(position);
    if (stub === undefined) {
      this.stubs.set(position, stub = this.readStub(position));
      if (stub?.to.kind === "import") add(this.ofImports, stub.to.import.name, position);
      else if (stub) add(this.ofFunctions, stub.to.address, position);
    }
    return stub;
  }

  /** The stubs of imports found so far, by the name of the import. */
  get byImport(): ReadonlyMap<string, readonly number[]> {
    return this.ofImports;
  }

  /** The stubs found so far that jump to a function of the image. */
  of(start: Address): readonly number[] {
    return this.ofFunctions.get(start) ?? [];
  }

  /** The slots with the address of a function of the image. */
  slotsOf(start: Address): Address[] {
    return Array.from(this.bySlot).filter(([, to]) => to.kind === "function" && to.address === start).map(([slot]) => slot);
  }

  private readStub(position: number): FoundStub | null {
    const block = this.code.block(position);
    const first = block[0]!;
    const jump = first.size === 4 && this.code.bytes(position, 4).toHex() === ENDBR64 ? block[1] : first;
    if (jump?.flow.kind !== "jump" || jump.flow.to !== null || jump.memory === null) return null;
    const to = this.bySlot.get(jump.memory);
    return to ? { to, size: jump.offset + jump.size - position } : null;
  }
}

function add<Key>(positions: Map<Key, number[]>, key: Key, position: number): void {
  const known = positions.get(key);
  if (known) known.push(position);
  else positions.set(key, [position]);
}
