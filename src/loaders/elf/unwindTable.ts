import { type Address, address } from "../../shared/index.ts";
import type { ElfFile } from "./elfFile.ts";
import { type Segment, SegmentType } from "./segments.ts";

const WHAT = "unwind table";
/** Version 1, with the encodings that GNU ld and lld write. */
const EXPECTED = 0x3b03_1b01;

/** The starts of functions in .eh_frame_hdr. A program without symbols still has them. */
export function readUnwindStarts(file: ElfFile, segments: readonly Segment[]): Address[] {
  const segment = segments.find(({ type }) => type === SegmentType.unwindTable);
  if (!segment) return [];
  const header = file.entry(WHAT, segment.offset, 12, (view, at) => ({ format: view.getUint32(at, true), count: view.getUint32(at + 8, true) }));
  if (!header) return [];
  if (header.format !== EXPECTED) {
    file.report(WHAT, `the format 0x${header.format.toString(16)} is not supported`);
    return [];
  }
  return file.table({ what: WHAT, offset: segment.offset + 12n, count: BigInt(header.count), entrySize: 8 }, (view, at) =>
    address(BigInt.asUintN(64, segment.address + BigInt(view.getInt32(at, true)))));
}
