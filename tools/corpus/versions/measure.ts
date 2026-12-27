import { openDecoder } from "../../../src/decoder/index.ts";
import { analyzeImage, compareVersions, type OpenImage, pairVersions } from "../../../src/engine/index.ts";
import { loadImage, readDebugInfo } from "../../../src/loaders/index.ts";
import type { Address } from "../../../src/shared/index.ts";

interface Count { right: number; wrong: number }

/** How well gander pairs the functions of two versions. */
export interface VersionsMeasure {
  /** The pairs that gander is sure of, and the probable ones. Only functions with a name in both files count. */
  sure: Count;
  probable: Count;
  /** The functions that are in both files, and that have no pair. */
  missed: number;
  /** The place in the list of changes of each function that the update fixed. null: the list does not have it. */
  fixed: Record<string, number | null>;
  /** Each wrong pair. */
  problems: string[];
}

/** One version: the program, and the file with the names of its functions, which gander does not see. */
export interface Version { program: string; names: string }

export async function measureVersions(old: Version, next: Version, fixed: readonly string[]): Promise<VersionsMeasure> {
  const [one, other] = [await open(old.program), await open(next.program)];
  const [oldNames, nextNames] = [await namesIn(old.names), await namesIn(next.names)];
  const matches = pairVersions(one, other);
  const result: VersionsMeasure = { sure: { right: 0, wrong: 0 }, probable: { right: 0, wrong: 0 }, missed: 0, fixed: {}, problems: [] };
  for (const [from, { to, why }] of matches.functions) {
    const [before, after] = [oldNames.get(from), nextNames.get(to)];
    if (!before || !after) continue;
    const count = why === "alike" || why === "facts" ? result.probable : result.sure;
    if (!before.isDisjointFrom(after)) count.right++;
    else {
      count.wrong++;
      result.problems.push(`${[...before][0]} is not ${[...after][0]} (${why})`);
    }
  }
  const free = new Set([...matches.next.keys()].filter((at) => !matches.functions.values().some(({ to }) => to === at)).flatMap((at) => [...nextNames.get(at) ?? []]));
  result.missed = [...matches.old.keys()].filter((at) => !matches.functions.has(at) && [...oldNames.get(at) ?? []].some((name) => free.has(name))).length;
  const changes = compareVersions(one, other, matches).filter(({ kind }) => kind === "function");
  for (const name of fixed) {
    const place = changes.findIndex(({ from, to }) => from !== null && to !== null && (oldNames.get(from)?.has(name) || nextNames.get(to)?.has(name)));
    result.fixed[name] = place < 0 ? null : place + 1;
  }
  return result;
}

async function open(path: string): Promise<OpenImage> {
  const { image, bytes } = await load(path);
  const opened = analyzeImage(await openDecoder(), image, await readDebugInfo(image, bytes), bytes);
  for (const _ of opened.functions.discover());
  return opened;
}

/** One place can have several names. A part such as `parse.part.0` has the name of its function. */
async function namesIn(path: string): Promise<Map<Address, Set<string>>> {
  const names = new Map<Address, Set<string>>();
  for (const { name, address, kind } of (await load(path)).image.symbols) {
    if (kind === "function") names.set(address, (names.get(address) ?? new Set()).add(name.replace(/\.(?:part|constprop|isra|cold|lto_priv).*/, "")));
  }
  return names;
}

async function load(path: string) {
  const loaded = loadImage(await Bun.file(path).bytes());
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return loaded;
}
