import { findCodeRanges } from "../../../src/loaders/index.ts";
import type { Reading } from "./summary.ts";
import { number, run } from "./llvm.ts";

const LARGEST_DEBUG_INFO = 24n * 1024n * 1024n;

/** An entry of the debug information, as LLVM writes it. `origin`: the one that it completes. */
interface Entry { name: string | null; origin: string | null }

/** Compares where the functions of the debug information start, their names, and where the variables with an address are. */
export async function compareDebugInfo(path: string, { image, summary, functions, globals }: Reading, llvm: string): Promise<string[]> {
  const size = image.debugSections.reduce((total, section) => total + (section.compression?.size ?? section.size), 0n);
  if (!summary.debug || size > LARGEST_DEBUG_INFO) return [];
  const code = findCodeRanges(image);
  const entries = new Map<string, Entry>();
  const starts = new Map<string, string>(); // where each function starts, and its entry
  const variables = new Set<string>();
  const text = await run([`${llvm}/llvm-dwarfdump`, "--debug-info", "--debug-types", path]);
  for (const entry of text.split(/\n(?=0x[0-9a-f]+: )/)) {
    const [, at, tag] = /^(0x[0-9a-f]+): +DW_TAG_(\w+)/.exec(entry) ?? [];
    if (tag === "variable") {
      const place = /DW_AT_location\s+\(DW_OP_addrx? (0x[0-9a-f]+)\)/.exec(entry)?.[1];
      if (place && image.sections.some(({ address, size }) => address !== null && BigInt(place) >= address && BigInt(place) < address + size)) variables.add(number(place));
    }
    if (tag !== "subprogram") continue;
    entries.set(at!, {
      name: /DW_AT_name\s+\("(.*)"\)/.exec(entry)?.[1]?.replace(/(?:\\[0-7]{3})+/g, (codes) => Buffer.from(codes.slice(1).split("\\").map((code) => parseInt(code, 8))).toString()).replace(/\\(["\\])/g, "$1") ?? null,
      origin: /DW_AT_(?:abstract_origin|specification)\s+\((?:cu \+ 0x[0-9a-f]+ => \{)?(0x[0-9a-f]+)/.exec(entry)?.[1] ?? null,
    });
    const low = /DW_AT_low_pc\s+\((0x[0-9a-f]+)\)/.exec(entry)?.[1];
    const high = /DW_AT_high_pc\s+\((0x[0-9a-f]+)\)/.exec(entry)?.[1];
    const ranges = /DW_AT_ranges\s+\((.*?)\)\)/s.exec(entry)?.[1]?.concat(")");
    const found = ranges ? [...ranges.matchAll(/\[(0x[0-9a-f]+), (0x[0-9a-f]+)\)/g)].map(([, from, to]) => [BigInt(from!), BigInt(to!)] as const) : low && high ? [[BigInt(low), BigInt(high)] as const] : [];
    for (const [from, to] of found) if (from < to && code.some(({ start, end }) => from >= start && from < end)) starts.set(number(from), at!);
  }
  const nameOf = (at: string | null | undefined, depth = 8): string | null => {
    const entry = at && depth > 0 ? entries.get(at) : null;
    return entry ? entry.name ?? nameOf(entry.origin, depth - 1) : null;
  };
  const ours = new Set(functions.flatMap(({ ranges }) => ranges.map(({ start }) => number(start))));
  // Several functions can start at one place, and gander gives all of them.
  const names = Map.groupBy(functions.flatMap(({ name, ranges }) => ranges.map(({ start }) => ({ name, start: number(start) }))), ({ start }) => start);
  const others = [...starts].flatMap(([start, at]) => {
    const theirs = nameOf(at);
    const found = names.get(start);
    return !theirs || !found || found.some(({ name }) => name === theirs || name?.endsWith(`::${theirs}`)) ? [] : [`${found[0]!.name}, and LLVM ${theirs}`];
  });
  // The static variables of a function are with it.
  const ourVariables = new Set([...globals, ...functions.flatMap(({ locals }) => locals)].flatMap(({ places }) => places.flatMap(({ place }) => (place.kind === "address" ? [number(place.address)] : []))));
  const missingVariables = [...variables].filter((at) => !ourVariables.has(at));
  const missing = [...starts.keys()].filter((start) => !ours.has(start));
  const extra = [...ours].filter((start) => !starts.has(start));
  return [
    ...(missing.length > 0 ? [`functions of the debug information that only LLVM has: ${missing.length}, such as 0x${missing[0]}`] : []),
    ...(extra.length > 0 ? [`functions of the debug information that only gander has: ${extra.length}, such as 0x${extra[0]}`] : []),
    ...(missingVariables.length > 0 ? [`variables that only LLVM has: ${missingVariables.length}, such as 0x${missingVariables[0]}`] : []),
    ...(others.length > 0 ? [`functions of the debug information with another name: ${others.length}, such as ${others[0]}`] : []),
  ];
}
