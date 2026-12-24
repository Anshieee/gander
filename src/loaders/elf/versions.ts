import type { ImportLibrary } from "../image/import.ts";
import { type Dynamic, DynamicTag } from "./dynamic.ts";
import type { ElfFile } from "./elfFile.ts";

const WHAT = "needed versions";
/** A version number has 15 bits. */
const MAX_VERSIONS = 1 << 15;

/** Which library each dynamic symbol comes from. Only symbols with a version have one. */
export function readSymbolLibraries(file: ElfFile, dynamic: Dynamic, symbolCount: number): (symbol: number) => ImportLibrary {
  const offset = dynamic.offset(DynamicTag.symbolVersions, "symbol versions");
  if (offset === null) return () => ({ kind: "any" });
  const versions = file.table({ what: "symbol versions", offset, count: BigInt(symbolCount), entrySize: 2 }, (view, at) => view.getUint16(at, true) & (MAX_VERSIONS - 1));
  const libraries = readNeededVersions(file, dynamic);
  return (symbol) => libraries.get(versions[symbol] ?? 0) ?? { kind: "any" };
}

/** A list of libraries. Each one has a list of versions. */
function readNeededVersions(file: ElfFile, dynamic: Dynamic): Map<number, ImportLibrary> {
  const found = new Map<number, ImportLibrary>();
  let libraryAt = dynamic.offset(DynamicTag.neededVersions, WHAT);
  let read = 0;
  while (libraryAt !== null) {
    const library = file.entry(WHAT, libraryAt, 16, (view, at) => ({
      name: view.getUint32(at + 4, true),
      versions: BigInt(view.getUint32(at + 8, true)),
      next: BigInt(view.getUint32(at + 12, true)),
    }));
    if (!library) break;
    let versionAt: bigint | null = libraryAt + library.versions;
    while (versionAt !== null) {
      if (read++ > MAX_VERSIONS) {
        file.report(WHAT, "there are more versions than the format allows");
        return found;
      }
      const version: { number: number; name: number; next: bigint } | null = file.entry(WHAT, versionAt, 16, (view, at) => ({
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
