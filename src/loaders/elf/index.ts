import { type Address, address } from "../../shared/index.ts";
import { computeCoverage } from "../coverage/coverage.ts";
import type { FunctionHint } from "../image/functionHint.ts";
import type { ImageSymbol } from "../image/symbol.ts";
import type { LoadResult } from "../loadImage.ts";
import { type Dynamic, DynamicTag, readDynamic } from "./dynamic.ts";
import { readDynamicSymbols } from "./dynamicSymbols.ts";
import { ElfFile } from "./elfFile.ts";
import { readHeader } from "./header.ts";
import { describeDebugSections } from "./debugSections.ts";
import { describeImports, describePointers } from "./imports.ts";
import { readBuildId } from "./notes.ts";
import { readRelocations } from "./relocations.ts";
import { describeSections, type ElfSection, readSections, SectionType } from "./sections.ts";
import { readMappings, readSegments, type Segment, SegmentType } from "./segments.ts";
import { describeSymbols, type ElfSymbol, readSymbols, SYMBOL_SIZE } from "./symbols.ts";
import { readUnwindRecords } from "./unwindRecords.ts";
import { readUnwindTable, type UnwindEntry } from "./unwindTable.ts";
import { readSymbolVersions } from "./versions.ts";

const X86_64 = 62;
const TYPES: Record<number, "executable" | "shared"> = { 2: "executable", 3: "shared" };

export const isElf = (bytes: Uint8Array) => bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46;

export function loadElf(bytes: Uint8Array): LoadResult {
  if (bytes[4] !== 2 || bytes[5] !== 1) return { kind: "unsupported", reason: "only 64-bit little-endian ELF files are supported" };
  const file = new ElfFile(bytes);
  const header = readHeader(file);
  if (!header) return { kind: "unsupported", reason: "the ELF header is not complete" };
  const type = TYPES[header.type];
  if (header.machine !== X86_64) return { kind: "unsupported", reason: `ELF machine ${header.machine} is not supported` };
  if (!type) return { kind: "unsupported", reason: `ELF type ${header.type} is not supported` };

  const segments = readSegments(file, header);
  const mappings = readMappings(file, segments);
  const elfSections = readSections(file, header);
  const sections = describeSections(file, elfSections);
  const dynamic = readDynamic(file, segments, mappings);
  const relocations = readRelocations(file, dynamic);
  const dynamicSymbols = readDynamicSymbols(file, dynamic, elfSections, relocations);
  const versions = readSymbolVersions(file, dynamic, dynamicSymbols.length);
  const fromStatic = describeSymbols(readStaticSymbols(file, elfSections), "static");
  const fromDynamic = describeSymbols(dynamicSymbols, "dynamic", versions.versionOf);
  const symbols = [...fromStatic.named, ...fromDynamic.named];
  const unwindTable = readUnwindTable(file, segments);
  const { extents, landingPads } = readUnwindRecords(file, mappings, unwindTable);
  const entry = header.entry === 0n ? null : address(header.entry);
  const soname = dynamic.value(DynamicTag.soname);

  return { kind: "loaded", image: {
    architecture: "x86-64",
    entry,
    mappings,
    fixedAddress: type === "executable",
    sections,
    symbols,
    imports: describeImports(dynamicSymbols, relocations, versions.libraryOf),
    functionHints: collectHints(entry, dynamic, symbols, unwindTable),
    codeExtents: [...extents, ...symbols.filter(({ kind, size }) => kind === "function" && size > 0n).map(({ address: start, size }) => ({ start, size }))],
    landingPads,
    pointers: describePointers(dynamicSymbols, relocations),
    debugSections: describeDebugSections(file, elfSections),
    details: { format: "elf", elf: {
      type,
      interpreter: readInterpreter(file, segments),
      needed: dynamic.all(DynamicTag.needed).map((name) => dynamic.strings.at(Number(name))),
      soname: soname === null ? null : dynamic.strings.at(Number(soname)),
      buildId: readBuildId(file, segments, elfSections),
      relocations,
      otherSymbols: [...fromStatic.other, ...fromDynamic.other],
    } },
    coverage: computeCoverage(bytes, file.claims),
    diagnostics: file.diagnostics,
  } };
}

function readStaticSymbols(file: ElfFile, sections: readonly ElfSection[]): ElfSymbol[] {
  const table = sections.find(({ type }) => type === SectionType.symbols);
  if (!table) return [];
  const names = sections[table.link];
  if (!names) {
    file.report("symbols", "the table with the names is missing");
    return [];
  }
  return readSymbols(file, "symbols", table.offset, table.size / BigInt(SYMBOL_SIZE), file.strings("symbol names", names.offset, names.size));
}

function readInterpreter(file: ElfFile, segments: readonly Segment[]): string | null {
  const segment = segments.find(({ type }) => type === SegmentType.interpreter);
  return segment ? file.strings("interpreter", segment.offset, segment.fileSize).at(0) : null;
}

function collectHints(entry: Address | null, dynamic: Dynamic, symbols: readonly ImageSymbol[], unwindTable: readonly UnwindEntry[]): FunctionHint[] {
  const initializer = dynamic.value(DynamicTag.initializer);
  const finalizer = dynamic.value(DynamicTag.finalizer);
  const hints: FunctionHint[] = [];
  if (entry !== null) hints.push({ address: entry, origin: "entry" });
  if (initializer !== null) hints.push({ address: address(initializer), origin: "initializer" });
  if (finalizer !== null) hints.push({ address: address(finalizer), origin: "finalizer" });
  for (const symbol of symbols) {
    if (symbol.kind === "function" || symbol.kind === "resolver") hints.push({ address: symbol.address, origin: "symbol" });
  }
  for (const { start } of unwindTable) hints.push({ address: start, origin: "unwindTable" });
  return hints;
}
