import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { AnalysisResult } from "../discovery/result.ts";

/**
 * The analysis finds something else for the same file. Change it together with the analysis: a test
 * fails when the result of the fixtures changes and this does not.
 */
export const ANALYSIS_VERSION = 14;

const MAGIC = "gander analysis\n";
/** All the arrays start at a multiple of this, which the ones with 64 bits need. */
const ALIGNMENT = 8;
/** The magic, and then the sizes of the header and of the whole file. */
const PREFIX_SIZE = 32;

const PARTS = {
  starts: Int32Array, moved: Int32Array, entries: Int32Array, stubs: Int32Array, endless: Int32Array, ranges: Int32Array, data: BigUint64Array, references: Uint32Array, pointers: Uint32Array,
} as const satisfies { [Name in keyof AnalysisResult]: unknown };

type PartName = keyof typeof PARTS;
interface Header { version: number; /** The number of elements of each array. */ parts: Record<PartName, number> }

const pathOf = (folder: string, hash: string) => join(folder, `${hash}.analysis`);
const align = (size: number) => Math.ceil(size / ALIGNMENT) * ALIGNMENT;

/** Reads the analysis of the file with a hash. null: there is none, or another version of gander wrote it. */
export function readAnalysis(folder: string, hash: string): AnalysisResult | null {
  const path = pathOf(folder, hash);
  if (!existsSync(path)) return null;
  // The system reads only the pages that something uses, so a file of any size opens at once.
  const bytes = Bun.mmap(path, { shared: false });
  if (bytes.length < PREFIX_SIZE || new TextDecoder().decode(bytes.subarray(0, MAGIC.length)) !== MAGIC) return null;
  const sizes = new DataView(bytes.buffer, bytes.byteOffset, PREFIX_SIZE);
  if (sizes.getFloat64(24, true) !== bytes.length) return null;
  const headerSize = sizes.getUint32(16, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(PREFIX_SIZE, PREFIX_SIZE + headerSize))) as Header;
  if (header.version !== ANALYSIS_VERSION) return null;

  let at = align(PREFIX_SIZE + headerSize);
  const read = (name: PartName) => {
    const type = PARTS[name];
    const part = new type(bytes.buffer as ArrayBuffer, bytes.byteOffset + at, header.parts[name]);
    at = align(at + part.byteLength);
    return part;
  };
  return Object.fromEntries(Object.keys(PARTS).map((name) => [name, read(name as PartName)])) as unknown as AnalysisResult;
}

export async function writeAnalysis(folder: string, hash: string, result: AnalysisResult): Promise<void> {
  const names = Object.keys(PARTS) as PartName[];
  const parts = Object.fromEntries(names.map((name) => [name, result[name].length])) as Header["parts"];
  const header = new TextEncoder().encode(JSON.stringify({ version: ANALYSIS_VERSION, parts } satisfies Header));
  const size = names.reduce((at, name) => align(at + result[name].byteLength), align(PREFIX_SIZE + header.length));

  const bytes = new Uint8Array(size);
  const sizes = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode(MAGIC));
  sizes.setUint32(16, header.length, true);
  sizes.setFloat64(24, size, true);
  bytes.set(header, PREFIX_SIZE);
  let at = align(PREFIX_SIZE + header.length);
  for (const name of names) {
    const { buffer, byteOffset, byteLength } = result[name];
    bytes.set(new Uint8Array(buffer, byteOffset, byteLength), at);
    at = align(at + byteLength);
  }

  // Another gander can have the same file open, so it changes in one step.
  await mkdir(folder, { recursive: true });
  const temporary = `${pathOf(folder, hash)}.${process.pid}`;
  try {
    await Bun.write(temporary, bytes);
    await rename(temporary, pathOf(folder, hash));
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
