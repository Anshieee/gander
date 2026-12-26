import { address } from "../../shared/index.ts";
import { findInFile, type Mapping } from "../image/mapping.ts";
import { type ElfFile, StringTable } from "./elfFile.ts";
import { type Segment, SegmentType } from "./segments.ts";

export const DynamicTag = {
  needed: 1, pltRelocationsSize: 2, hash: 4, strings: 5, symbols: 6, relocations: 7, relocationsSize: 8, stringsSize: 10,
  initializer: 12, finalizer: 13, soname: 14, pltRelocations: 23, constructors: 25, constructorsSize: 27, relrSize: 35, relr: 36,
  androidRelocations: 0x60000011, androidRelocationsSize: 0x60000012, androidRelr: 0x6fffe000, androidRelrSize: 0x6fffe001,
  gnuHash: 0x6ffffef5, symbolVersions: 0x6ffffff0, neededVersions: 0x6ffffffe, neededVersionsCount: 0x6fffffff, definedVersions: 0x6ffffffc,
} as const;

/** What the file tells the loader of the system. It works for files without section headers too. */
export class Dynamic {
  readonly strings: StringTable;

  constructor(private readonly file: ElfFile, private readonly mappings: readonly Mapping[], private readonly entries: readonly { tag: bigint; value: bigint }[]) {
    const strings = this.offset(DynamicTag.strings, "dynamic strings");
    this.strings = strings === null ? new StringTable(new Uint8Array()) : file.strings("dynamic strings", strings, this.value(DynamicTag.stringsSize) ?? 0n);
  }

  get exists(): boolean {
    return this.entries.length > 0;
  }

  all(tag: number): bigint[] {
    return this.entries.filter((entry) => entry.tag === BigInt(tag)).map((entry) => entry.value);
  }

  value(tag: number): bigint | null {
    return this.all(tag)[0] ?? null;
  }

  /** The place in the file of the table that a tag points to. */
  offset(tag: number, what: string): bigint | null {
    const at = this.value(tag);
    if (at === null) return null;
    const found = findInFile(this.mappings, address(at));
    if (!found) this.file.report(what, `the address 0x${at.toString(16)} has no bytes in the file`);
    return found?.offset ?? null;
  }
}

export function readDynamic(file: ElfFile, segments: readonly Segment[], mappings: readonly Mapping[]): Dynamic {
  const segment = segments.find(({ type }) => type === SegmentType.dynamic);
  const entries = !segment ? [] : file.table({ what: "dynamic table", offset: segment.offset, count: segment.fileSize / 16n, entrySize: 16 }, (view, at) => ({
    tag: view.getBigUint64(at, true),
    value: view.getBigUint64(at + 8, true),
  }));
  const end = entries.findIndex(({ tag }) => tag === 0n);
  return new Dynamic(file, mappings, end === -1 ? entries : entries.slice(0, end));
}
