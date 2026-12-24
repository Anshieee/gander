import { ElfFile } from "./elfFile.ts";
import { readHeader } from "./header.ts";
import { readBuildId } from "./notes.ts";
import { readSegments, SegmentType } from "./segments.ts";

/** What the first page of a file in memory says about it. `size`: from its first address to its last one. null: it is not the start of an ELF file. */
export function readLoadedFile(page: Uint8Array): { size: bigint; buildId: string | null } | null {
  if (Buffer.from(page.subarray(1, 4)).toString() !== "ELF") return null;
  const file = new ElfFile(page);
  const header = readHeader(file);
  if (!header) return null;
  const segments = readSegments(file, header);
  const loaded = segments.filter(({ type }) => type === SegmentType.load);
  const start = loaded[0]?.address ?? 0n;
  return { size: loaded.reduce((end, { address, memorySize }) => (address + memorySize > end ? address + memorySize : end), start) - start, buildId: readBuildId(file, segments, []) };
}
