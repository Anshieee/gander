import { inflateSync, zstdDecompressSync } from "node:zlib";
import { hex } from "../../shared/index.ts";
import type { Diagnostic } from "../../shared/index.ts";
import { findCodeRanges } from "../image/codeRanges.ts";
import type { DebugSection } from "../image/debugSection.ts";
import type { Image } from "../image/image.ts";
import type { DebugInfo } from "./debugInfo.ts";
import { LineTable } from "./lineTable.ts";
import type { TypeTable } from "./types.ts";
import type { DebugVariable } from "./variables.ts";
import { PACKAGE_SECTIONS, readModule, SECTIONS, type Sections } from "./readModule.ts";
import { readSplitSections } from "../elf/debugSections.ts";

const NO_TYPES: TypeTable = { ids: [], get: () => { throw new Error("there are no types"); } };

/** More than this does not fit in the memory of the reader. */
const MAX_SIZE = 2n ** 31n;

/**
 * Reads the DWARF of an image. An image without it gives an empty result. `splitFiles`: the bytes of its .dwo
 * and .dwp files. The result says which .dwo files are missing.
 */
export async function readDebugInfo(image: Image, bytes: Uint8Array, splitFiles: readonly Uint8Array[] = []): Promise<DebugInfo> {
  const diagnostics: Diagnostic[] = [];
  const nothing = () => ({ functions: [], lines: LineTable.empty, types: NO_TYPES, globals: [], missingFiles: [], diagnostics });
  let total = 0n;
  const unpackAll = (described: readonly DebugSection[], bytes: Uint8Array): Sections | null => {
    const sections = new Map<string, Uint8Array>();
    for (const section of described) {
      if (!SECTIONS.includes(section.name)) continue;
      total += section.compression?.size ?? section.size;
      if (total > MAX_SIZE) {
        diagnostics.push({ part: "debug information", problem: `it has more than ${hex(MAX_SIZE)} bytes, and gander cannot read that much` });
        return null;
      }
      try {
        sections.set(section.name, unpack(section, bytes));
      } catch (error) {
        diagnostics.push({ part: section.name, problem: `the compressed bytes cannot be read: ${(error as Error).message}` });
      }
    }
    return sections;
  };
  const sections = unpackAll(image.debugSections.filter(({ name }) => !PACKAGE_SECTIONS.includes(name)), bytes);
  if (!sections?.has(".debug_info")) return nothing();
  const files = [sections];
  for (const file of splitFiles) {
    const split = unpackAll(readSplitSections(file), file);
    if (!split) break;
    files.push(split);
  }
  try {
    const info = await readModule(files, findCodeRanges(image));
    return { ...info, globals: info.globals.filter((variable) => !isRemoved(image, variable)), diagnostics: [...diagnostics, ...info.diagnostics] };
  } catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError)) throw error;
    diagnostics.push({ part: "debug information", problem: `the reader failed: ${error.message}` });
    return nothing();
  }
}

/** Linkers keep the entries of the variables that they removed, with an address where there is no section, such as 0. */
function isRemoved({ sections }: Image, { places: [first] }: DebugVariable): boolean {
  if (first?.place.kind !== "address" || sections.length === 0) return false;
  const at = first.place.address;
  return !sections.some(({ address, size }) => address !== null && at >= address && at < address + size);
}

function unpack({ offset, size, compression }: DebugSection, bytes: Uint8Array): Uint8Array {
  const stored = bytes.subarray(Number(offset), Number(offset + size));
  if (!compression) return stored;
  // The limit stops a few bytes that say that they are gigabytes. It cannot be 0.
  const options = { maxOutputLength: Math.max(1, Number(compression.size)) };
  return compression.format === "zstd" ? zstdDecompressSync(stored, options) : inflateSync(stored, options);
}
