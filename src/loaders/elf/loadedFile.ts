import { ElfFile } from "./elfFile.ts";
import { readHeader } from "./header.ts";
import { readBuildId } from "./notes.ts";
import { readSegments, SegmentType } from "./segments.ts";

const PAGE = 0x1000n;
const floor = (at: bigint) => at - (at % PAGE);

/** A part of a file that the system puts in memory, in whole pages. `from` and `to`: how far they are from the start of the file in memory. */
export interface LoadedPart { from: bigint; to: bigint; offset: bigint }

/** What the first page of a file in memory says about it. */
export interface LoadedFile {
  /** From its first address to its last one. */
  size: bigint;
  parts: readonly LoadedPart[];
  /** How far the list for the dynamic linker is from the start. null: it has none. */
  dynamic: { from: bigint; size: bigint } | null;
  /** How far the path of the dynamic linker is from the start. null: the file names none. */
  interpreter: bigint | null;
  buildId: string | null;
  /** The part with the rules to go up the stack. `from`: how far it is from the start in memory, and `offset` in the file. null: it has none. */
  callFrames: { from: bigint; offset: bigint; size: bigint } | null;
}

/** null: it is not the start of an ELF file. */
export function readLoadedFile(page: Uint8Array): LoadedFile | null {
  if (Buffer.from(page.subarray(1, 4)).toString() !== "ELF") return null;
  const file = new ElfFile(page);
  const header = readHeader(file);
  if (!header) return null;
  const segments = readSegments(file, header);
  const loaded = segments.filter(({ type }) => type === SegmentType.load);
  const start = loaded[0]?.address ?? 0n;
  const table = segments.find(({ type }) => type === SegmentType.unwindTable);
  const part = table && loaded.find(({ address, fileSize }) => table.address >= address && table.address < address + fileSize);
  const dynamic = segments.find(({ type }) => type === SegmentType.dynamic);
  const interpreter = segments.find(({ type }) => type === SegmentType.interpreter);
  return {
    parts: loaded.map(({ address, offset, fileSize }) => ({ from: floor(address) - floor(start), to: floor(address + fileSize + PAGE - 1n) - floor(start), offset: floor(offset) })),
    dynamic: dynamic ? { from: dynamic.address - floor(start), size: dynamic.memorySize } : null,
    interpreter: interpreter ? interpreter.address - floor(start) : null,
    size: loaded.reduce((end, { address, memorySize }) => (address + memorySize > end ? address + memorySize : end), start) - start,
    buildId: readBuildId(file, segments, []),
    // The rules come after their table, in the same part.
    callFrames: part ? { from: table.address - start, offset: table.offset, size: part.address + part.fileSize - table.address } : null,
  };
}
