import type { Image } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { StubFinder } from "./stubs.ts";

const POINTER_SIZE = 8;

/** The positions of functions whose address is in the data, in an image that the system never moves. */
export function findPointers(code: Code, memory: Memory, stubs: StubFinder, { mappings, imports }: Image): number[] {
  // Before the system writes the address of an import, its slot can lead back to the import stub.
  const slots = new Set(imports.flatMap((entry) => entry.slots));
  const found = new Set<number>();
  for (const { address: start, source, permissions } of mappings) {
    if (permissions.execute || !source) continue;
    const bytes = memory.read(start, Number(source.size));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let at = Number(-start & 7n); at + POINTER_SIZE <= bytes.length; at += POINTER_SIZE) {
      // Programs use only the low 47 bits. This check is much faster than reading a bigint.
      if (view.getUint32(at + 4, true) > 0x7fff) continue;
      const to = address(view.getBigUint64(at, true));
      if ((code.looksLikeFunction(to) || stubs.startsStub(to)) && !slots.has(address(start + BigInt(at)))) found.add(code.positionOf(to)!);
    }
  }
  return [...found];
}
