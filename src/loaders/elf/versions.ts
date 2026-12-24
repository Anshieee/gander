import type { ImportLibrary } from "../image/import.ts";
import type { SymbolVersion } from "../image/symbol.ts";
import { type Dynamic, DynamicTag } from "./dynamic.ts";
import type { ElfFile } from "./elfFile.ts";

const NEEDED = "needed versions";
const DEFINED = "defined versions";
/** A version number has 15 bits. */
const MAX_VERSIONS = 1 << 15;
/** The other bit: a symbol that a program only gets when it asks for this version. */
const NOT_DEFAULT = 1 << 15;
/** 0 and 1 are for symbols without a version. */
const FIRST_VERSION = 2;

/** The versions of the dynamic symbols, by the number of the symbol. */
export interface SymbolVersions {
  /** The library that an import comes from. Only imports with a version have one. */
  libraryOf(symbol: number): ImportLibrary;
  /** The version of something that the file has. */
  versionOf(symbol: number): SymbolVersion | null;
}

export function readSymbolVersions(file: ElfFile, dynamic: Dynamic, symbolCount: number): SymbolVersions {
  const offset = dynamic.offset(DynamicTag.symbolVersions, "symbol versions");
  if (offset === null) return { libraryOf: () => ({ kind: "any" }), versionOf: () => null };
  const numbers = file.table({ what: "symbol versions", offset, count: BigInt(symbolCount), entrySize: 2 }, (view, at) => view.getUint16(at, true));
  const needed = readNeededVersions(file, dynamic);
  const defined = readDefinedVersions(file, dynamic);
  return {
    libraryOf: (symbol) => needed.get((numbers[symbol] ?? 0) % MAX_VERSIONS) ?? { kind: "any" },
    versionOf(symbol) {
      const number = numbers[symbol] ?? 0;
      const name = defined.get(number % MAX_VERSIONS);
      return name === undefined ? null : { name, isDefault: (number & NOT_DEFAULT) === 0, isFirst: number % MAX_VERSIONS === FIRST_VERSION };
    },
  };
}

/** A list of libraries. Each one has a list of versions. */
function readNeededVersions(file: ElfFile, dynamic: Dynamic): Map<number, ImportLibrary> {
  const found = new Map<number, ImportLibrary>();
  let libraryAt = dynamic.offset(DynamicTag.neededVersions, NEEDED);
  let read = 0;
  while (libraryAt !== null) {
    const library = file.entry(NEEDED, libraryAt, 16, (view, at) => ({
      name: view.getUint32(at + 4, true),
      versions: BigInt(view.getUint32(at + 8, true)),
      next: BigInt(view.getUint32(at + 12, true)),
    }));
    if (!library) break;
    let versionAt: bigint | null = libraryAt + library.versions;
    while (versionAt !== null) {
      if (read++ > MAX_VERSIONS) {
        file.report(NEEDED, "there are more versions than the format allows");
        return found;
      }
      const version: { number: number; name: number; next: bigint } | null = file.entry(NEEDED, versionAt, 16, (view, at) => ({
        number: view.getUint16(at + 6, true),
        name: view.getUint32(at + 8, true),
        next: BigInt(view.getUint32(at + 12, true)),
      }));
      if (!version) break;
      found.set(version.number, { kind: "named", library: dynamic.strings.at(library.name), version: dynamic.strings.at(version.name) });
      versionAt = version.next === 0n ? null : versionAt + version.next;
    }
    libraryAt = library.next === 0n ? null : libraryAt + library.next;
  }
  return found;
}

/** The names of the versions that the file has, by their number. */
function readDefinedVersions(file: ElfFile, dynamic: Dynamic): Map<number, string> {
  const found = new Map<number, string>();
  let at = dynamic.offset(DynamicTag.definedVersions, DEFINED);
  for (let read = 0; at !== null; read++) {
    if (read > MAX_VERSIONS) {
      file.report(DEFINED, "there are more versions than the format allows");
      return found;
    }
    const version: { number: number; names: bigint; next: bigint } | null = file.entry(DEFINED, at, 20, (view, start) => ({
      number: view.getUint16(start + 4, true),
      names: BigInt(view.getUint32(start + 12, true)),
      next: BigInt(view.getUint32(start + 16, true)),
    }));
    // The first name is the one of the version. The others are the versions that it continues.
    const name = version && file.entry(DEFINED, at + version.names, 8, (view, start) => view.getUint32(start, true));
    if (!version || name === null) break;
    // Number 1 is the name of the library itself.
    if (version.number >= FIRST_VERSION) found.set(version.number, dynamic.strings.at(name));
    at = version.next === 0n ? null : at + version.next;
  }
  return found;
}
