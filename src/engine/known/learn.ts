import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import type { Folders } from "../storage/folders.ts";
import { LIBRARY_FILE, writeLibrary } from "./libraryFile.ts";
import { makeLibrary } from "./makeLibrary.ts";
import { indexShelf, learnedFolder, type LibraryInfo, Shelf } from "./shelf.ts";

export interface LearnedLibrary extends LibraryInfo { functions: number }

/** The libraries that the user taught gander. */
export const learnedLibraries = (folders: Folders): readonly LearnedLibrary[] => Shelf.open(learnedFolder(folders))?.libraries ?? [];

/** `foo` for `libfoo.a`. */
export const nameOfLibrary = (path: string) => basename(path).replace(/^lib(?=.)/, "").replace(/\.(?:a|o|rlib)$/, "");

/** A library has one file, so a new version takes the place of the one with the same name. */
const fileOf = (name: string, folders: Folders) => join(learnedFolder(folders), `${encodeURIComponent(name)}${LIBRARY_FILE}`);

/**
 * Learns the functions of archives and object files, so that gander knows them in programs without symbols. The files of each entry are one library. Gives how many
 * functions each one has, and null for one without code for x86-64.
 */
export async function learnLibraries(files: ReadonlyMap<string, readonly string[]>, folders: Folders): Promise<Map<string, number | null>> {
  const decoder = await openDecoder();
  const learned = new Map<string, number | null>();
  for (const [name, paths] of files) {
    const library = makeLibrary({ name, version: null }, await Promise.all(paths.map((path) => Bun.file(path).bytes())), decoder);
    if (library) await writeLibrary(fileOf(name, folders), library);
    learned.set(name, library && library.parts.filter(({ kind }) => kind === "code").length);
  }
  await indexShelf(learnedFolder(folders));
  return learned;
}

/** false: gander did not learn it. */
export async function forgetLibrary(name: string, folders: Folders): Promise<boolean> {
  const file = fileOf(name, folders);
  if (!existsSync(file)) return false;
  await rm(file);
  await indexShelf(learnedFolder(folders));
  return true;
}
