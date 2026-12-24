import { join } from "node:path";
import { address } from "../../shared/index.ts";
import type { CodeRange } from "../image/codeRanges.ts";
import type { DebugInfo } from "./debugInfo.ts";
import { LineTable, type SourceLine } from "./lineTable.ts";

/** Must match `SECTIONS` in reader/src/lib.rs. */
export const SECTIONS = [
  ".debug_info", ".debug_abbrev", ".debug_str", ".debug_line", ".debug_line_str", ".debug_str_offsets",
  ".debug_addr", ".debug_ranges", ".debug_rnglists", ".debug_aranges", ".debug_types",
];
/** Must match `NONE` and the tables in reader/src/output.rs. */
const NONE = 0xffff_ffff;
const FUNCTION_FIELDS = 5;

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
  const places = new Uint32Array(memory.buffer, result, 12);
  // A copy, because the module and its memory are thrown away.
  const table = (index: number) => memory.buffer.slice(places[index * 2]!, places[index * 2]! + places[index * 2 + 1]!);
  const functions = new Uint32Array(table(0));
  const ranges = new BigUint64Array(table(1));
  const rows = new BigUint64Array(table(2));
  const text = new Uint8Array(table(3));
  const textStarts = new Uint32Array(table(4));
  const problems = new Uint32Array(table(5));

  const decoder = new TextDecoder();
  const known = new Map<number, string>();
  const string = (index: number): string => {
    let value = known.get(index);
    if (value === undefined) known.set(index, value = decoder.decode(text.subarray(textStarts[index]!, textStarts[index + 1]!)));
    return value;
  };
  const line = (file: number, line: number): SourceLine | null => (file === NONE ? null : { file: string(file), line });

  return {
    functions: Array.from({ length: functions.length / FUNCTION_FIELDS }, (_, i) => {
      const [name, file, number, first, count] = functions.subarray(i * FUNCTION_FIELDS) as unknown as [number, number, number, number, number];
      return {
        name: name === NONE ? null : string(name),
        ranges: Array.from({ length: count }, (_, j) => {
          const [start, end] = ranges.subarray((first + j) * 2) as unknown as [bigint, bigint];
          return { start: address(start), size: end - start };
        }),
        declared: line(file, number),
      };
    }),
    lines: new LineTable(rows.filter((_, i) => i % 2 === 0), (row) => {
      const place = rows[row * 2 + 1]!;
      return line(Number(place & 0xffff_ffffn), Number(place >> 32n));
    }),
    diagnostics: Array.from(problems, (index) => ({ part: "debug information", problem: string(index) })),
  };
}
