import { address } from "../../shared/index.ts";
import type { Mapping } from "../image/mapping.ts";
import type { ElfRelocation } from "./details.ts";
import { type Dynamic, DynamicTag } from "./dynamic.ts";
import type { ElfFile } from "./elfFile.ts";
import { readAndroidRelocations, readRelr } from "./packedRelocations.ts";
import { type ElfSection, IN_MEMORY, SectionType } from "./sections.ts";

const ENTRY_SIZE = 24;

/** The relocations that change the memory of the program when it starts. */
export function readRelocations(file: ElfFile, dynamic: Dynamic, mappings: readonly Mapping[], sections: readonly ElfSection[]): ElfRelocation[] {
  const table = <T>(what: string, start: number, size: number, read: (offset: bigint, size: bigint) => T[]): T[] => {
    const offset = dynamic.offset(start, what);
    return offset === null ? [] : read(offset, dynamic.value(size) ?? 0n);
  };
  const plain = (what: string) => (offset: bigint, size: bigint) => readTable(file, what, offset, size);
  const relr = (offset: bigint, size: bigint) => readRelr(file, mappings, offset, size);
  return [
    ...table("relocations", DynamicTag.relocations, DynamicTag.relocationsSize, plain("relocations")),
    ...table("packed relocations", DynamicTag.relr, DynamicTag.relrSize, relr),
    ...table("packed relocations", DynamicTag.androidRelr, DynamicTag.androidRelrSize, relr),
    ...table("packed relocations of Android", DynamicTag.androidRelocations, DynamicTag.androidRelocationsSize, (offset, size) => readAndroidRelocations(file, offset, size)),
    ...table("import relocations", DynamicTag.pltRelocations, DynamicTag.pltRelocationsSize, plain("import relocations")),
    // A static program does its own relocations, and only its sections say where they are.
    ...(dynamic.exists ? [] : sections.filter(({ type, flags }) => type === SectionType.relocations && flags & IN_MEMORY).flatMap(({ offset, size }) => readTable(file, "relocations", offset, size))),
  ];
}

export function readTable(file: ElfFile, what: string, offset: bigint, size: bigint): ElfRelocation[] {
  return file.table({ what, offset, count: size / BigInt(ENTRY_SIZE), entrySize: ENTRY_SIZE }, (view, at) => ({
    address: address(view.getBigUint64(at, true)),
    type: view.getUint32(at + 8, true),
    symbol: view.getUint32(at + 12, true),
    addend: view.getBigInt64(at + 16, true),
  }));
}
