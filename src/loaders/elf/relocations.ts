import { address } from "../../shared/index.ts";
import type { ElfRelocation } from "./details.ts";
import { type Dynamic, DynamicTag } from "./dynamic.ts";
import type { ElfFile } from "./elfFile.ts";

const ENTRY_SIZE = 24;

export function readRelocations(file: ElfFile, dynamic: Dynamic): ElfRelocation[] {
  return [
    ...readTable(file, dynamic, "relocations", DynamicTag.relocations, DynamicTag.relocationsSize),
    ...readTable(file, dynamic, "import relocations", DynamicTag.pltRelocations, DynamicTag.pltRelocationsSize),
  ];
}

function readTable(file: ElfFile, dynamic: Dynamic, what: string, start: number, size: number): ElfRelocation[] {
  const offset = dynamic.offset(start, what);
  if (offset === null) return [];
  const count = (dynamic.value(size) ?? 0n) / BigInt(ENTRY_SIZE);
  return file.table({ what, offset, count, entrySize: ENTRY_SIZE }, (view, at) => ({
    address: address(view.getBigUint64(at, true)),
    type: view.getUint32(at + 8, true),
    symbol: view.getUint32(at + 12, true),
    addend: view.getBigInt64(at + 16, true),
  }));
}
