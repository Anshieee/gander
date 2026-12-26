import { address, fileOffset } from "../../shared/index.ts";
import type { AddressRange, Mapping } from "../image/mapping.ts";
import type { ElfFile } from "./elfFile.ts";
import type { ElfHeader } from "./header.ts";

export const SegmentType = { load: 1, dynamic: 2, interpreter: 3, note: 4, threadData: 7, unwindTable: 0x6474e550, readOnlyLater: 0x6474e552 } as const;

export interface Segment { type: number; flags: number; offset: bigint; address: bigint; fileSize: bigint; memorySize: bigint; alignment: bigint }

const ENTRY_SIZE = 56;

export function readSegments(file: ElfFile, { segments: { offset, count, entrySize } }: ElfHeader): Segment[] {
  if (count === 0n) return [];
  if (entrySize < ENTRY_SIZE) {
    file.report("program headers", `an entry has ${entrySize} bytes, and it needs ${ENTRY_SIZE}`);
    return [];
  }
  return file.table({ what: "program headers", offset, count, entrySize }, (view, at) => ({
    type: view.getUint32(at, true),
    flags: view.getUint32(at + 4, true),
    offset: view.getBigUint64(at + 8, true),
    address: view.getBigUint64(at + 16, true),
    fileSize: view.getBigUint64(at + 32, true),
    memorySize: view.getBigUint64(at + 40, true),
    alignment: view.getBigUint64(at + 48, true),
  }));
}

export function readMappings(file: ElfFile, segments: readonly Segment[]): Mapping[] {
  let codeSize = 0n;
  return segments.filter((segment) => segment.type === SegmentType.load && segment.memorySize > 0n).map((segment) => {
    const wanted = segment.fileSize < segment.memorySize ? segment.fileSize : segment.memorySize;
    const source = file.clip(segment.offset, wanted);
    if (source.size < wanted) file.report("program headers", `${wanted - source.size} bytes of the segment at 0x${segment.address.toString(16)} are outside the file`);
    file.claims.push({ ...source, level: "mapped", what: "mapped bytes without a section" });
    const execute = (segment.flags & 1) !== 0;
    if (execute) codeSize += source.size;
    // A damaged file can map the same code thousands of times, and then nobody could decode it all.
    const tooMuch = execute && codeSize > BigInt(file.bytes.length);
    if (tooMuch) file.report("program headers", `the code of the segment at 0x${segment.address.toString(16)} is left out, because the file maps more code than it holds`);
    return {
      address: address(segment.address),
      size: segment.memorySize,
      source: source.size > 0n && !tooMuch ? { offset: fileOffset(source.offset), size: source.size } : null,
      permissions: { read: (segment.flags & 4) !== 0, write: (segment.flags & 2) !== 0, execute },
    };
  });
}

/** The memory that the system lets nobody write after the relocations, such as `.data.rel.ro` and most times `.got`. */
export function readSealed(segments: readonly Segment[]): AddressRange[] {
  return segments.filter(({ type }) => type === SegmentType.readOnlyLater).map((segment) => ({ address: address(segment.address), size: segment.memorySize }));
}
