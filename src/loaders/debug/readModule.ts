import { join } from "node:path";
import type { CodeRange } from "../image/codeRanges.ts";
import type { DebugInfo } from "./debugInfo.ts";
import { LineTable, type SourceLine } from "./lineTable.ts";
import { readTypes } from "./readTypes.ts";
import { readVariables } from "./readVariables.ts";
import { Table, Tables } from "./tables.ts";
import type { TypeId } from "./types.ts";

/** Must match `SECTIONS` in reader/src/lib.rs. */
export const SECTIONS = [
  ".debug_info", ".debug_abbrev", ".debug_str", ".debug_line", ".debug_line_str", ".debug_str_offsets",
  ".debug_addr", ".debug_ranges", ".debug_rnglists", ".debug_aranges", ".debug_types", ".debug_loc", ".debug_loclists",
];

interface Exports {
  memory: WebAssembly.Memory;
  allocate(section: number, size: number): number;
  read(): number;
}

let compiled: Promise<WebAssembly.Module> | undefined;

/**
 * Runs the reader on the sections. It throws a WebAssembly.RuntimeError when the module fails, for
 * example because damaged data makes it use too much memory.
 */
export async function readModule(sections: ReadonlyMap<string, Uint8Array>, code: readonly CodeRange[]): Promise<DebugInfo> {
  compiled ??= Bun.file(join(import.meta.dir, "reader/debug-reader.wasm")).arrayBuffer().then((bytes) => WebAssembly.compile(bytes));
  const { memory, allocate, read } = (await WebAssembly.instantiate(await compiled, {})).exports as unknown as Exports;
  const give = (index: number, bytes: Uint8Array) => {
    const at = allocate(index, bytes.length); // it can move the memory
    new Uint8Array(memory.buffer).set(bytes, at);
  };
  for (const [name, bytes] of sections) give(SECTIONS.indexOf(name), bytes);
  give(SECTIONS.length, new Uint8Array(BigUint64Array.from(code.flatMap(({ start, end }) => [start, end])).buffer));

  const result = read(); // it can move the memory too
  const tables = new Tables(memory.buffer, result);
  const { functions, ranges, rows, problems } = tables;
  const line = (file: number | null, line: number): SourceLine | null => (file === null ? null : { file: tables.string(file), line });
  const variables = readVariables(tables);

  return {
    functions: Table.rows(0, functions.count).map((row) => ({
      name: tables.name(functions.optional(row, 0)),
      ranges: Table.rows(functions.number(row, 3), functions.number(row, 4)).map((at) => ({ start: ranges.address(at, 0), size: ranges.wide(at, 2) - ranges.wide(at, 0) })),
      declared: line(functions.optional(row, 1), functions.number(row, 2)),
      returns: functions.optional(row, 5) as TypeId | null,
      variadic: functions.number(row, 6) === 1,
      ...(variables.get(row) ?? { parameters: [], locals: [] }),
    })),
    lines: new LineTable(BigUint64Array.from({ length: rows.count }, (_, row) => rows.wide(row, 0)), (row) => line(rows.optional(row, 2), rows.number(row, 3))),
    types: readTypes(tables),
    globals: variables.get(null)?.locals ?? [],
    diagnostics: Table.rows(0, problems.count).map((row) => ({ part: "debug information", problem: tables.string(problems.number(row, 0)) })),
  };
}
