import { type Address, address } from "../../shared/index.ts";
import { findInFile, type Mapping } from "../image/mapping.ts";
import type { Pointer } from "../image/pointer.ts";
import { type Dynamic, DynamicTag } from "./dynamic.ts";
import type { ElfFile } from "./elfFile.ts";
import { type ElfSection, SectionType } from "./sections.ts";

const SLOT = 8n;

/** The functions that run before the program, or when the system loads the library. They are in the order in which they run. */
export function readConstructors(file: ElfFile, dynamic: Dynamic, sections: readonly ElfSection[], mappings: readonly Mapping[], pointers: readonly Pointer[]): Address[] {
  const first = dynamic.value(DynamicTag.initializer);
  const at = dynamic.value(DynamicTag.constructors);
  // A static program has no dynamic table. Its own code finds the list.
  const section = dynamic.exists ? undefined : sections.find(({ type }) => type === SectionType.constructors);
  const list = section ?? (at === null ? null : { address: at, size: dynamic.value(DynamicTag.constructorsSize) ?? 0n });
  return [...(first ? [address(first)] : []), ...(list ? readList(file, mappings, pointers, address(list.address), list.size / SLOT) : [])];
}

function readList(file: ElfFile, mappings: readonly Mapping[], pointers: readonly Pointer[], start: Address, count: bigint): Address[] {
  const found = findInFile(mappings, start);
  const values = found ? file.table({ what: "constructors", offset: found.offset, count, entrySize: Number(SLOT) }, (view, at) => view.getBigUint64(at, true)) : [];
  const moved = new Map(pointers.filter(({ at }) => at >= start && at < start + count * SLOT).map(({ at, to }) => [at as bigint, to]));
  // 0 and -1 are the ends that old linkers put in the list.
  return values.map((value, i) => moved.get(start + BigInt(i) * SLOT) ?? address(value)).filter((to) => to !== 0n && to !== 2n ** 64n - 1n);
}
