import { type Address, address } from "../../shared/index.ts";
import type { KnownPart } from "../known/knownParts.ts";
import { LIBRARY_VERSION } from "../known/libraryFile.ts";
import type { LibraryInfo, Shelf } from "../known/shelf.ts";
import { cachePath, versionWith } from "./analysisFile.ts";
import { readFlatFile, writeFlatFile } from "./flatFile.ts";

/** Change it when `Matcher` or `chooseLibraries` find something else in the same file. */
const MATCH_VERSION = 1;

interface Saved { libraries: LibraryInfo[]; parts: [address: string, name: string, names: readonly string[], library: number | null, by: KnownPart["by"], kind: KnownPart["kind"]][] }

const versionFor = (shelves: readonly Shelf[], corrections: string) => [versionWith(corrections), LIBRARY_VERSION, MATCH_VERSION, ...shelves.map(({ id }) => id)].join(".");

/** What the file with a hash has of the libraries of some shelves. null: it is not saved, or the shelves have changed. */
export function readKnown(folder: string, hash: string, shelves: readonly Shelf[], corrections: string): Map<Address, KnownPart> | null {
  const file = readFlatFile<"json">(cachePath(folder, hash, corrections, "known"), versionFor(shelves, corrections));
  if (!file) return null;
  const { libraries, parts } = JSON.parse(new TextDecoder().decode(file.json)) as Saved;
  return new Map(parts.map(([at, name, names, library, by, kind]) => [address(BigInt(at)), { name, names, library: library === null ? null : libraries[library]!, by, kind }]));
}

export function writeKnown(folder: string, hash: string, shelves: readonly Shelf[], known: ReadonlyMap<Address, KnownPart>, corrections: string): Promise<void> {
  const libraries = [...new Set([...known.values()].flatMap(({ library }) => library ?? []))];
  const saved: Saved = { libraries, parts: [...known].map(([at, { name, names, library, by, kind }]) => [String(at), name, names, library && libraries.indexOf(library), by, kind]) };
  return writeFlatFile(cachePath(folder, hash, corrections, "known"), versionFor(shelves, corrections), { json: new TextEncoder().encode(JSON.stringify(saved)) });
}
