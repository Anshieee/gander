import { type Image, type LoadResult, loadImage, readDebugInfo } from "../../../src/loaders/index.ts";
import { hex } from "../../../src/shared/index.ts";

/** What gander reads in a file, as numbers that a person can compare. */
export interface Summary {
  relocations: number;
  needed: number;
  sections: number;
  imports: number;
  functionSymbols: { static: number; dynamic: number };
  hints: number;
  unwindRecords: number;
  debug: { functions: number; types: number; lines: number; globals: number } | null;
  /** The part of the file that gander reads, and the bytes that nothing describes. */
  coverage: { decoded: number; unknown: number };
  problems: string[];
}

export interface Reading { summary: Summary; image: Image; /** Where each function of the debug information starts. */ debugStarts: ReadonlySet<string> }

export async function readFile(bytes: Uint8Array): Promise<Reading | Extract<LoadResult, { kind: "unsupported" }>> {
  const result = loadImage(bytes);
  if (result.kind === "unsupported") return result;
  const { image } = result;
  const hasDebugInfo = image.debugSections.some(({ name }) => name === ".debug_info");
  const info = hasDebugInfo ? await readDebugInfo(image, bytes) : null;
  const sum = (kind: string) => Number(image.coverage.filter((range) => range.kind === kind).reduce((total, { size }) => total + size, 0n));
  const functions = (table: string) => image.symbols.filter((symbol) => symbol.table === table && (symbol.kind === "function" || symbol.kind === "resolver")).length;
  const { elf } = image.details;
  return {
    image,
    debugStarts: new Set(info?.functions.flatMap(({ ranges }) => ranges.map(({ start }) => hex(start)))),
    summary: {
      relocations: elf.relocations.length,
      needed: elf.needed.length,
      sections: image.sections.length,
      imports: image.imports.length,
      functionSymbols: { static: functions("static"), dynamic: functions("dynamic") },
      hints: image.functionHints.length,
      unwindRecords: image.functionHints.filter(({ origin }) => origin === "unwindTable").length,
      debug: info && { functions: info.functions.length, types: [...info.types.ids].length, lines: info.lines.count, globals: info.globals.length },
      coverage: { decoded: sum("decoded"), unknown: sum("unknown") },
      problems: [...image.diagnostics, ...(info?.diagnostics ?? [])].map(({ part, problem }) => `${part}: ${problem}`),
    },
  };
}
