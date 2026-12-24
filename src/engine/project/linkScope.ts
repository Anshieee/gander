import { type Image, type Import, loadImage } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { Exports } from "./exports.ts";
import { LibraryFiles } from "./libraryFiles.ts";

/** An address in one of the files of a project. */
export interface Location { path: string; address: Address }

/** Where an import goes. */
export type ImportLink =
  | { kind: "linked"; target: Location }
  /** A library has it, but not at an address: it is a thread variable. */
  | { kind: "noAddress"; path: string }
  /** It can be in any of these, and there is no file for them. */
  | { kind: "libraryNotFound"; libraries: readonly string[] }
  /** Many different files have the name of the library. The user has to choose one. */
  | { kind: "ambiguous"; library: string; candidates: readonly string[] }
  /** All the libraries are there, and none has it. */
  | { kind: "exportNotFound" };

export type Library =
  | { kind: "found"; name: string; path: string; exports: Exports }
  | { kind: "notFound"; name: string }
  | { kind: "ambiguous"; name: string; candidates: readonly string[] };

/** A program and the libraries that the system loads with it, in the order in which it looks for a name. */
export class LinkScope {
  private constructor(readonly libraries: readonly Library[]) {}

  /** `places`: the files and folders where the libraries can be. */
  static async open(program: string, places: readonly string[]): Promise<LinkScope | { problem: string }> {
    const files = await LibraryFiles.open(program, places);
    if ("problem" in files) return files;
    const loaded = loadImage(await Bun.file(program).bytes());
    if (loaded.kind === "unsupported") return { problem: loaded.reason };
    const libraries: Library[] = [{ kind: "found", name: loaded.image.details.elf.soname ?? "", path: program, exports: new Exports(loaded.image) }];
    const names = new Set(libraries.map(({ name }) => name));
    const waiting: Image[] = [loaded.image];
    for (const image of waiting) { // each library that is found adds itself at the end
      for (const name of image.details.elf.needed) {
        if (names.has(name)) continue;
        names.add(name);
        const [library, ...others] = await files.find(name);
        if (!library) {
          libraries.push({ kind: "notFound", name });
        } else if (others.length > 0) {
          libraries.push({ kind: "ambiguous", name, candidates: [library, ...others].map(({ path }) => path) });
        } else {
          libraries.push({ kind: "found", name, path: library.path, exports: new Exports(library.image) });
          waiting.push(library.image);
        }
      }
    }
    return new LinkScope(libraries);
  }

  /** The first library that has the import gives it, whatever library the file names for its version. */
  link(imported: Import): ImportLink {
    for (const library of this.libraries) {
      const found = library.kind === "found" ? library.exports.find(imported) : undefined;
      if (library.kind !== "found" || !found) continue;
      return found.address === null ? { kind: "noAddress", path: library.path } : { kind: "linked", target: { path: library.path, address: found.address } };
    }
    const { from } = imported;
    const unknown = this.libraries.filter(({ kind }) => kind !== "found");
    const named = from.kind === "named" ? unknown.filter(({ name }) => name === from.library) : [];
    const possible = named.length > 0 ? named : unknown;
    const ambiguous = possible.find((library) => library.kind === "ambiguous");
    if (ambiguous) return { kind: "ambiguous", library: ambiguous.name, candidates: ambiguous.candidates };
    return possible.length > 0 ? { kind: "libraryNotFound", libraries: possible.map(({ name }) => name) } : { kind: "exportNotFound" };
  }
}
