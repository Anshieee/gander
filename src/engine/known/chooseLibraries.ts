import type { Address } from "../../shared/index.ts";
import { Candidates } from "./candidates.ts";
import { hashStart, type Library, START } from "./library.ts";
import { readLibrary } from "./libraryFile.ts";
import type { Program } from "./program.ts";
import type { Possible, Shelf } from "./shelf.ts";

/** Fewer functions than this can be the same by chance, or because the compiler put them in both. */
export const LEAST = 5;
/** Two versions of a library have almost the same first bytes, so gander reads these and compares all the bytes. */
const CLOSE = 0.9;
const MAX_READ = 12;
const MAX_LIBRARIES = 40;

/**
 * Which libraries have functions of a program. It takes the one with most, then the one with most of the functions that are left, and so
 * on. When no version is the one of the program, that gives the versions that have most of it together. `learned`: those of the user.
 */
export function chooseLibraries(program: Program, starts: readonly Address[], shelves: readonly Shelf[]): { learned: Library[]; usual: Library[] } {
  const left = new Map<number, number[]>();
  for (const start of starts) {
    const place = program.placeOf(start);
    const there = program.at(place);
    if (!there || there.offset + START > there.bytes.length) continue;
    const hash = hashStart(there.bytes, there.offset, START);
    const same = left.get(hash);
    if (same) same.push(place);
    else left.set(hash, [place]);
  }
  const [learned, usual]: [Library[], Library[]] = [[], []];
  const found = new Set<number>();
  const take = (places: Iterable<number>) => {
    for (const place of places) found.add(place);
    for (const [hash, all] of left) if (all.every((place) => found.has(place))) left.delete(hash);
  };
  for (const library of shelves.filter(({ isLearned }) => isLearned).flatMap((shelf) => [...shelf.read()])) {
    const candidates = new Candidates(program, library.parts);
    const same = starts.map((start) => program.placeOf(start)).filter((place) => candidates.at(place).length > 0);
    if (same.length === 0) continue;
    learned.push(library);
    take(same);
  }

  const isPossible = ({ hashes }: Possible) => hashes.length >= LEAST;
  let possible = shelves.filter(({ isLearned }) => !isLearned).flatMap((shelf) => shelf.find(left.keys())).filter(isPossible);
  // Only what they have in common stays in memory, because a large library needs many megabytes.
  const read = new Map<string, ReadonlySet<number>>();
  const readOne = ({ path, hashes }: Possible) => {
    let same = read.get(path);
    if (!same) {
      const candidates = new Candidates(program, readLibrary(path)?.parts.filter(({ isCopied }) => !isCopied) ?? []);
      read.set(path, same = new Set(hashes.flatMap((hash) => left.get(hash)!).filter((place) => candidates.at(place).length > 0)));
    }
    return same;
  };
  while (possible.length > 0 && usual.length < MAX_LIBRARIES) {
    possible.sort((a, b) => b.hashes.length - a.hashes.length || a.functions - b.functions);
    const most = possible[0]!.hashes.length;
    const best = possible.filter(({ hashes }) => hashes.length >= most * CLOSE).slice(0, MAX_READ)
      .map((entry) => ({ path: entry.path, same: readOne(entry) }))
      .map((entry) => ({ ...entry, count: [...entry.same].filter((place) => !found.has(place)).length }))
      .reduce((a, b) => (b.count > a.count ? b : a));
    if (best.count >= LEAST) {
      usual.push(readLibrary(best.path)!);
      take(best.same);
    }
    possible = possible.filter(({ path }) => path !== best.path).map((entry) => ({ ...entry, hashes: entry.hashes.filter((hash) => left.has(hash)) })).filter(isPossible);
  }
  return { learned, usual };
}
