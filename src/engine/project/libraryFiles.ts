import { readdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { type Image, loadImage } from "../../loaders/index.ts";
import { resolveInside } from "./resolveInside.ts";

export interface LibraryFile { path: string; image: Image }

/** Every file in a folder, by its name. */
interface FolderIndex { root: string; byName: ReadonlyMap<string, readonly string[]> }

/** Finds the files of libraries, only where the user says. It never looks in the folders of this computer by itself. */
export class LibraryFiles {
  private constructor(private readonly chosen: readonly LibraryFile[], private readonly folders: readonly FolderIndex[]) {}

  /** `places`: files, and folders to search with all that is in them. The folder of the program is searched too, but not the ones in it. */
  static async open(program: string, places: readonly string[]): Promise<LibraryFiles | { problem: string }> {
    const chosen: LibraryFile[] = [];
    const folders = [indexFolder(dirname(program), false)];
    for (const place of places) {
      const found = await stat(place).catch(() => null);
      if (!found) return { problem: `there is no file or folder ${place}` };
      if (found.isDirectory()) {
        folders.push(indexFolder(place, true));
        continue;
      }
      const loaded = loadImage(await Bun.file(place).bytes());
      if (loaded.kind === "unsupported") return { problem: `${place}: ${loaded.reason}` };
      chosen.push({ path: place, image: loaded.image });
    }
    return new LibraryFiles(chosen, await Promise.all(folders));
  }

  /** The files that can be a library. A file that the user chose goes before those in the folders. */
  async find(name: string): Promise<readonly LibraryFile[]> {
    const chosen = this.chosen.filter(({ path, image }) => basename(path) === name || image.details.elf.soname === name);
    if (chosen.length > 0) return chosen;
    const paths = await Promise.all(this.folders.flatMap(({ root, byName }) => (byName.get(name) ?? []).map((path) => resolveInside(root, path))));
    const found = new Map<string, LibraryFile>();
    for (const path of new Set(paths)) {
      if (path === null || !(await stat(path)).isFile()) continue;
      const bytes = await Bun.file(path).bytes();
      const loaded = loadImage(bytes);
      const content = String(Bun.hash(bytes)); // copies of one file are the same library
      if (loaded.kind === "loaded" && !found.has(content)) found.set(content, { path, image: loaded.image });
    }
    return [...found.values()];
  }
}

async function indexFolder(root: string, recursive: boolean): Promise<FolderIndex> {
  const byName = new Map<string, string[]>();
  // Not the `recursive` of readdir: it follows links, and fails when they go in a circle.
  const addFolder = async (folder: string): Promise<void> => {
    const entries = await readdir(join(root, folder), { withFileTypes: true }).catch(() => []); // a folder of root cannot be read
    const inner: Promise<void>[] = [];
    for (const entry of entries) {
      const path = join(folder, entry.name);
      const known = byName.get(entry.name);
      if (entry.isDirectory()) inner.push(...(recursive ? [addFolder(path)] : []));
      else if (known) known.push(path);
      else byName.set(entry.name, [path]);
    }
    await Promise.all(inner);
  };
  await addFolder("");
  return { root, byName };
}
