import { findCodeRanges } from "../../../src/loaders/index.ts";
import type { Reading } from "./summary.ts";

const LARGEST_DEBUG_INFO = 6n * 1024n * 1024n;

/** What gander and LLVM say differently about a file. `llvm`: the folder of its programs. */
export async function compareWithLlvm(path: string, reading: Reading, llvm: string): Promise<string[]> {
  return (await Promise.all([compareTables(path, reading, llvm), compareUnwindRecords(path, reading, llvm), compareFunctions(path, reading, llvm)])).flat();
}

async function compareTables(path: string, { image, summary }: Reading, llvm: string): Promise<string[]> {
  const text = await run([`${llvm}/llvm-readelf`, "--elf-output-style=JSON", "--sections", "--dynamic-table", "--relocs", "--dyn-symbols", "--symbols", path]);
  let file: any;
  try {
    [file] = JSON.parse(text);
  } catch {
    return ["llvm-readelf cannot read the file"];
  }
  const differences: string[] = [];
  const compare = (what: string, theirs: number, ours: number) => {
    if (theirs !== ours) differences.push(`${what}: LLVM ${theirs}, gander ${ours}`);
  };
  const sections: any[] = (file.Sections ?? []).map((entry: any) => entry.Section);
  // Relocations of sections that are not in memory are only for the linker. prelink adds the ones in .gnu.conflict, for a faster start.
  const inMemory = new Set(sections.filter(({ Flags, Name }) => Flags.Value & 2 && Name.Name !== ".gnu.conflict").map(({ Index }) => Index));
  const relocations = (file.Relocations ?? []).filter((table: any) => sections.length === 0 || inMemory.has(table.SectionIndex)).flatMap((table: any) => table.Relocs ?? []);
  compare("relocations", relocations.length, summary.relocations);
  compare("sections", sections.filter(({ Type }) => Type.Value !== 0).length, summary.sections);
  compare("needed libraries", (file.DynamicSection ?? []).filter((entry: any) => entry.Type === "NEEDED").length, summary.needed);
  const defined = (symbols: any[] | undefined) => (symbols ?? []).map((entry) => entry.Symbol ?? entry)
    .filter(({ Type, Section, Name }) => (Type.Value === 2 || Type.Value === 10) && Section.Value !== 0 && Section.Value !== 0xfff1 && Name.Name !== "").length;
  compare("static function symbols", defined(file.Symbols), summary.functionSymbols.static);
  compare("dynamic function symbols", defined(file.DynamicSymbols), summary.functionSymbols.dynamic);
  if (image.sections.length === 0 && sections.length === 0) return differences.filter((text) => !text.startsWith("static"));
  return differences;
}

/** Compares how many pieces of code have an unwind record. A file with only debug information has none to compare. */
async function compareUnwindRecords(path: string, { image, summary }: Reading, llvm: string): Promise<string[]> {
  if (!image.sections.some(({ name, offset }) => name === ".eh_frame" && offset !== null)) return [];
  // LLVM also prints .debug_frame, which comes first.
  const records = (await run([`${llvm}/llvm-dwarfdump`, "--eh-frame", path])).split(".eh_frame contents:")[1] ?? "";
  const theirs = records.match(/^[0-9a-f]+ [0-9a-f]+ [0-9a-f]+ FDE /gm)?.length ?? 0;
  return theirs === summary.unwindRecords ? [] : [`unwind records: LLVM ${theirs}, gander ${summary.unwindRecords}`];
}

/** Compares where the functions of the debug information start. */
async function compareFunctions(path: string, { image, summary, debugStarts }: Reading, llvm: string): Promise<string[]> {
  const size = image.debugSections.reduce((total, section) => total + (section.compression?.size ?? section.size), 0n);
  if (!summary.debug || size > LARGEST_DEBUG_INFO * 4n) return [];
  const code = findCodeRanges(image);
  const starts = new Set<string>();
  const text = await run([`${llvm}/llvm-dwarfdump`, "--debug-info", path]);
  for (const entry of text.split(/\n(?=0x[0-9a-f]+: )/)) {
    if (!/^0x[0-9a-f]+: +DW_TAG_subprogram/.test(entry)) continue;
    const low = /DW_AT_low_pc\s+\((0x[0-9a-f]+)\)/.exec(entry)?.[1];
    const high = /DW_AT_high_pc\s+\((0x[0-9a-f]+)\)/.exec(entry)?.[1];
    const ranges = /DW_AT_ranges\s+\((.*?)\)\)/s.exec(entry)?.[1]?.concat(")");
    const found = ranges ? [...ranges.matchAll(/\[(0x[0-9a-f]+), (0x[0-9a-f]+)\)/g)].map(([, from, to]) => [BigInt(from!), BigInt(to!)] as const) : low && high ? [[BigInt(low), BigInt(high)] as const] : [];
    for (const [from, to] of found) if (from < to && code.some(({ start, end }) => from >= start && from < end)) starts.add(`0x${from.toString(16)}`);
  }
  const missing = [...starts].filter((start) => !debugStarts.has(start));
  const extra = [...debugStarts].filter((start) => !starts.has(start));
  return [
    ...(missing.length > 0 ? [`functions of the debug information that only LLVM has: ${missing.length}, such as ${missing[0]}`] : []),
    ...(extra.length > 0 ? [`functions of the debug information that only gander has: ${extra.length}, such as ${extra[0]}`] : []),
  ];
}

async function run(command: string[]): Promise<string> {
  const child = Bun.spawn(command, { stdout: "pipe", stderr: "ignore" });
  const text = await new Response(child.stdout).text();
  await child.exited;
  return text;
}
