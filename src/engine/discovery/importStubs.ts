import type { Image, Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";

/** endbr64: a mark for indirect jumps that does nothing here. */
const ENDBR64 = "f30f1efa";

interface Stub { import: Import; size: number }

/** Knows which import a piece of code reaches. */
export class ImportFinder {
  private readonly bySlot: ReadonlyMap<Address, Import>;
  private readonly stubs = new Map<number, Stub | null>();
  private readonly byName = new Map<string, number[]>();

  constructor(private readonly code: Code, image: Image) {
    this.bySlot = new Map(image.imports.flatMap((entry) => entry.slots.map((slot) => [slot, entry] as const)));
  }

  /** The import that a call reaches, through a stub or through the place where the system writes its address. */
  reachedBy(to: Address | null, slot: Address | null): Import | undefined {
    const position = to === null ? null : this.code.positionOf(to);
    if (position !== null) return this.stubAt(position)?.import;
    return slot === null ? undefined : this.bySlot.get(slot);
  }

  /** The stub at a position, if the code there only jumps to an import. */
  stubAt(position: number): Stub | null {
    let stub = this.stubs.get(position);
    if (stub === undefined) {
      this.stubs.set(position, stub = this.readStub(position));
      if (stub) this.byName.set(stub.import.name, [...(this.byName.get(stub.import.name) ?? []), position]);
    }
    return stub;
  }

  /** The stubs found so far, by the name of their import. */
  get stubsByName(): ReadonlyMap<string, readonly number[]> {
    return this.byName;
  }

  private readStub(position: number): Stub | null {
    const block = this.code.block(position);
    const first = block[0]!;
    const jump = first.size === 4 && this.code.bytes(position, 4).toHex() === ENDBR64 ? block[1] : first;
    if (jump?.flow.kind !== "jump" || jump.flow.to !== null || jump.memory === null) return null;
    const found = this.bySlot.get(jump.memory);
    return found ? { import: found, size: jump.offset + jump.size - position } : null;
  }
}
