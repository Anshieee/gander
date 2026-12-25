import { join } from "node:path";
import type { CodeRange } from "../image/codeRanges.ts";
import { CallSites } from "./callSites.ts";
import type { DebugInfo } from "./debugInfo.ts";
import { LineTable, type SourceLine } from "./lineTable.ts";
import { readTypes } from "./readTypes.ts";
import { readVariables } from "./readVariables.ts";
import { Table, Tables } from "./tables.ts";
import type { TypeId } from "./types.ts";

/** Only for .dwp files. Nothing reads the macros, but the index of the file has them, and gimli looks for all that it has. */
export const PACKAGE_SECTIONS = [".debug_cu_index", ".debug_tu_index", ".debug_macinfo", ".debug_macro"];

/** Must match `SECTIONS` in reader/src/lib.rs. */
export const SECTIONS = [
  ".debug_info", ".debug_abbrev", ".debug_str", ".debug_line", ".debug_line_str", ".debug_str_offsets",
  ".debug_addr", ".debug_ranges", ".debug_rnglists", ".debug_aranges", ".debug_types", ".debug_loc", ".debug_loclists",
  ...PACKAGE_SECTIONS,
];

interface Exports {
  memory: WebAssembly.Memory;
  allocate(file: number, section: number, size: number): number;
  allocate_code(size: number): number;
  read(): number;
}

let compiled: Promise<WebAssembly.Module> | undefined;

/** The bytes of each section of a file, by its name. */
export type Sections = ReadonlyMap<string, Uint8Array>;

/**
 * Runs the reader on the sections of the program, and of its .dwo and .dwp files. It throws a WebAssembly.RuntimeError when the module fails, for
 * example because damaged data makes it use too much memory.
 */
export async function readModule(files: readonly Sections[], code: readonly CodeRange[]): Promise<DebugInfo> {
  compiled ??= Bun.file(join(import.meta.dir, "reader/debug-reader.wasm")).arrayBuffer().then((bytes) => WebAssembly.compile(bytes));
  const { memory, allocate, allocate_code, read } = (await WebAssembly.instantiate(await compiled, {})).exports as unknown as Exports;
  // `allocate` can move the memory, so `at` must exist before `memory.buffer` is read.
  // JavaScript gets the places after 2 GB as negative numbers.
  const write = (at: number, bytes: Uint8Array) => new Uint8Array(memory.buffer).set(bytes, at >>> 0);
  for (const [i, sections] of files.entries()) for (const [name, bytes] of sections) write(allocate(i, SECTIONS.indexOf(name), bytes.length), bytes);
  const codeBytes = new Uint8Array(BigUint64Array.from(code.flatMap(({ start, end }) => [start, end])).buffer);
  write(allocate_code(codeBytes.length), codeBytes);

  const result = read() >>> 0; // it can move the memory too
  const tables = new Tables(memory.buffer, result);
  const { functions, ranges, rows, problems, splitFiles } = tables;
  const line = (file: number | null, line: number): SourceLine | null => (file === null ? null : { file: tables.string(file), line });
  const variables = readVariables(tables);

  return {
    functions: Table.rows(0, functions.count).map((row) => {
      const own = variables.get(row) ?? { parameters: [], results: [], locals: [] };
      return {
      name: tables.name(functions.optional(row, 0)),
      ranges: Table.rows(functions.number(row, 3), functions.number(row, 4)).map((at) => ({ start: ranges.address(at, 0), size: ranges.wide(at, 2) - ranges.wide(at, 0) })),
      declared: line(functions.optional(row, 1), functions.number(row, 2)),
      returns: functions.optional(row, 5) as TypeId | null ?? (own.results.length === 1 ? own.results[0]!.type : null),
      variadic: functions.number(row, 6) === 1,
      ...own,
      };
    }),
    lines: new LineTable(BigUint64Array.from({ length: rows.count }, (_, row) => rows.wide(row, 0)), (row) => line(rows.optional(row, 2), rows.number(row, 3))),
    calls: new CallSites(tables),
    types: readTypes(tables),
    globals: variables.get(null)?.locals ?? [],
    missingFiles: Table.rows(0, splitFiles.count).map((row) => ({ folder: tables.string(splitFiles.number(row, 0)), name: tables.string(splitFiles.number(row, 1)) })),
    diagnostics: Table.rows(0, problems.count).map((row) => ({ part: "debug information", problem: tables.string(problems.number(row, 0)) })),
  };
}
