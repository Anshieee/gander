import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Folders } from "../storage/folders.ts";
import { readFlatFile, writeFlatFile } from "../storage/flatFile.ts";
import { type Library, START } from "./library.ts";
import { LIBRARY_FILE, LIBRARY_VERSION, readLibrary } from "./libraryFile.ts";

export type LibraryInfo = Pick<Library, "name" | "version">;

/** A library of a shelf that can be in a program. `hashes`: those that both have. */
export interface Possible extends LibraryInfo { path: string; hashes: number[]; functions: number }

/** `id`: another one when the file changes. */
interface Listed extends LibraryInfo { file: string; functions: number; id: string }

/** The libraries that come with gander, which `tools/known-libraries` makes. */
export const BASE = join(import.meta.dir, "libraries");
/** The ones that the user taught it. */
export const learnedFolder = ({ data }: Folders) => join(data, "libraries");

const INDEX = "index";

/** A folder with libraries, and an index to know which ones a program can have without reading them. */
export class Shelf {
  private constructor(private readonly folder: string, readonly libraries: readonly Listed[], private readonly hashes: Uint32Array, private readonly ends: Uint32Array, private readonly owners: Uint16Array) {}

  /** null: there is none, or it is of another version of gander. */
  static open(folder: string): Shelf | null {
    const index = readFlatFile<"libraries" | "hashes" | "ends" | "owners">(join(folder, INDEX), LIBRARY_VERSION);
    if (!index) return null;
    const { libraries, hashes, ends, owners } = index;
    const numbers = (bytes: Uint8Array<ArrayBuffer>) => new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    return new Shelf(folder, JSON.parse(new TextDecoder().decode(libraries)) as Listed[], numbers(hashes), numbers(ends), new Uint16Array(owners.buffer, owners.byteOffset, owners.length / 2));
  }

  /** What the user taught gander is looked for in all programs, also when it is small. */
  get isLearned(): boolean {
    return this.folder !== BASE;
  }

  *read(): Generator<Library, void> {
    for (const { file } of this.libraries) {
      const library = readLibrary(join(this.folder, file));
      if (library) yield library;
    }
  }

  /** Changes when the libraries do. */
  get id(): string {
    return Bun.hash(JSON.stringify(this.libraries)).toString(16);
  }

  /** The libraries that have some of these hashes. */
  find(hashes: Iterable<number>): Possible[] {
    const found = new Map<number, number[]>();
    for (const hash of hashes) {
      const at = this.placeOf(hash);
      if (at === null) continue;
      for (let i = this.ends[at - 1] ?? 0; i < this.ends[at]!; i++) {
        const known = found.get(this.owners[i]!);
        if (known) known.push(hash);
        else found.set(this.owners[i]!, [hash]);
      }
    }
    return [...found].map(([number, hashes]) => {
      const { file, ...info } = this.libraries[number]!;
      return { ...info, path: join(this.folder, file), hashes };
    });
  }

  private placeOf(hash: number): number | null {
    let [low, high] = [0, this.hashes.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.hashes[middle]! < hash) low = middle + 1;
      else high = middle;
    }
    return this.hashes[low] === hash ? low : null;
  }
}

/** Makes the index of a folder again, after its files changed. */
export async function indexShelf(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  const libraries: Listed[] = [];
  const owners = new Map<number, number[]>();
  for (const file of (await readdir(folder)).filter((file) => file.endsWith(LIBRARY_FILE)).sort()) {
    const library = readLibrary(join(folder, file));
    if (!library) continue;
    const { name, version, parts } = library;
    const code = parts.filter(({ kind }) => kind === "code");
    for (const hash of new Set(code.filter(({ start, isCopied }) => start.size === START && !isCopied).map(({ start }) => start.hash))) {
      const known = owners.get(hash);
      if (known) known.push(libraries.length);
      else owners.set(hash, [libraries.length]);
    }
    libraries.push({ file, name, version, functions: code.length, id: Bun.hash(await Bun.file(join(folder, file)).bytes()).toString(16) });
  }
  const sorted = [...owners].sort(([a], [b]) => a - b);
  let end = 0;
  await writeFlatFile(join(folder, INDEX), LIBRARY_VERSION, {
    libraries: new TextEncoder().encode(JSON.stringify(libraries)),
    hashes: Uint32Array.from(sorted, ([hash]) => hash),
    ends: Uint32Array.from(sorted, ([, all]) => (end += all.length)),
    owners: Uint16Array.from(sorted.flatMap(([, all]) => all)),
  });
}
