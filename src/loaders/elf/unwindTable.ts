import { type Address, address } from "../../shared/index.ts";
import type { ElfFile } from "./elfFile.ts";
import { type Segment, SegmentType } from "./segments.ts";

const WHAT = "unwind table";
/** Version 1, with the encodings that GNU ld and lld write. */
const EXPECTED = 0x3b03_1b01;

export interface UnwindEntry {
  start: Address;
  /** Where the full record of this code is, in .eh_frame. */
  record: Address;
}

/** The index in .eh_frame_hdr. A program without symbols still has it. */
export function readUnwindTable(file: ElfFile, segments: readonly Segment[]): UnwindEntry[] {
  const segment = segments.find(({ type }) => type === SegmentType.unwindTable);
  if (!segment) return [];
  const header = file.entry(WHAT, segment.offset, 12, (view, at) => ({ format: view.getUint32(at, true), count: view.getUint32(at + 8, true) }));
  if (!header) return [];
  if (header.format !== EXPECTED) {
    file.report(WHAT, `the format 0x${header.format.toString(16)} is not supported`);
    return [];
  }
  const relative = (value: number) => address(BigInt.asUintN(64, segment.address + BigInt(value)));
  return file.table({ what: WHAT, offset: segment.offset + 12n, count: BigInt(header.count), entrySize: 8 }, (view, at) => ({
    start: relative(view.getInt32(at, true)),
    record: relative(view.getInt32(at + 4, true)),
  }));
}
