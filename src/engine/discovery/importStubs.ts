import type { Image, Import } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";

/** endbr64: a mark for indirect jumps that does nothing here. */
const ENDBR64 = "f30f1efa";

/** Knows which import a piece of code reaches. */
export class ImportFinder {
  private readonly bySlot: ReadonlyMap<Address, Import>;

  constructor(private readonly code: Code, image: Image) {
    this.bySlot = new Map(image.imports.flatMap((entry) => entry.slots.map((slot) => [slot, entry] as const)));
  }

  /** The import whose address the system writes to this place. */
  atSlot(slot: Address): Import | undefined {
    return this.bySlot.get(slot);
  }

  /** The stub at a position, if the code there only jumps to an import. */
  stubAt(position: number): { import: Import; size: number } | null {
    const block = this.code.block(position);
    const first = block[0]!;
    const jump = first.size === 4 && this.code.bytes(position, 4).toHex() === ENDBR64 ? block[1] : first;
    if (jump?.flow.kind !== "jump" || jump.flow.to !== null || jump.memory === null) return null;
    const found = this.atSlot(jump.memory);
    return found ? { import: found, size: jump.offset + jump.size - position } : null;
  }
}
