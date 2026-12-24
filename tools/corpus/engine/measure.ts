import { openDecoder } from "../../../src/decoder/index.ts";
import { analyzeImage } from "../../../src/engine/index.ts";
import { CoreDump, type Image, loadImage, readDebugInfo } from "../../../src/loaders/index.ts";
import type { Address } from "../../../src/shared/index.ts";
import { hide } from "./hide.ts";

/** How many of the real functions gander finds. A part such as `parse.cold` has a symbol of its own, so it counts as one. */
export interface Found {
  found: number;
  /** Starts that gander puts in the middle of a real function. */
  wrong: number;
}

export type Measure =
  | {
    kind: "analyzed";
    /** With all that the file says. */
    functions: number; switches: number; computedJumps: number;
    /** Places that the code reaches and that are not instructions. */
    invalid: number;
    /** null: the file has no symbols to compare with, or it is an object, which is nothing without them. */
    hidden: { real: number; stripped: Found; withoutUnwind: Found } | null;
  }
  | { kind: "skipped" };

export async function measure(path: string): Promise<Measure> {
  const bytes = await Bun.file(path).bytes();
  if (CoreDump.isCore(bytes)) return { kind: "skipped" };
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") return { kind: "skipped" };
  const { image } = loaded;
  const decoder = await openDecoder();
  const { functions } = analyzeImage(decoder, image, await readDebugInfo(image, loaded.bytes), loaded.bytes);
  const code = [...functions].filter((entry) => entry.kind === "code");
  const count = (what: "switches" | "computedJumps" | "invalid") => code.reduce((total, entry) => total + entry[what].length, 0);

  const isCode = (at: Address) => image.mappings.some(({ address, size, source, permissions }) => permissions.execute && source && at >= address && at < address + size);
  const symbols = image.symbols.filter(({ address }) => isCode(address));
  const real = new Map(symbols.filter(({ kind, table, size }) => kind === "function" && table === "static" && size > 0n).map(({ address, size }) => [address, size]));
  const named = new Set(symbols.map(({ address }) => address)); // assembly has more names inside a function

  const find = async (unwind: boolean): Promise<Found> => {
    const hidden = hide(bytes, unwind);
    const loaded = loadImage(hidden);
    if (loaded.kind === "unsupported") throw new Error(loaded.reason);
    const image: Image = { ...loaded.image, debugSections: [] };
    const { functions } = analyzeImage(decoder, image, await readDebugInfo(image, hidden), hidden);
    const starts = [...functions].flatMap((entry) => [entry.address, ...(entry.kind === "code" ? entry.parts.map(({ address }) => address) : [])]);
    return { found: starts.filter((at) => real.has(at)).length, wrong: starts.filter((at) => !named.has(at) && isInside(at)).length };
  };
  const sorted = [...real].sort(([a], [b]) => (a < b ? -1 : 1));
  const isInside = (at: Address) => {
    const last = sorted.findLast(([start]) => start < at);
    return last !== undefined && at < last[0] + last[1];
  };
  const canHide = image.details.elf.type !== "object" && real.size > 0;
  return {
    kind: "analyzed", functions: functions.count, switches: count("switches"), computedJumps: count("computedJumps"), invalid: count("invalid"),
    hidden: canHide ? { real: real.size, stripped: await find(false), withoutUnwind: await find(true) } : null,
  };
}
