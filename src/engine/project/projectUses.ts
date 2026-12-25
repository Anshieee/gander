import type { Import } from "../../loaders/index.ts";
import type { Address, Diagnostic } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { locate } from "../session/place.ts";
import type { Folders } from "../storage/folders.ts";
import { openFile } from "../storage/openFile.ts";
import { findUses, type Use } from "../uses/findUses.ts";
import { LibraryReader } from "./libraryFiles.ts";
import { type ImportLink, LinkScope } from "./linkScope.ts";
import { libraryPlaces, type Project } from "./project.ts";

/** The uses of one thing in a file. `target`: where the thing is, or why gander does not know. */
export interface FileUses { path: string; image: OpenImage; target: ImportLink; uses: readonly Use[] }

export interface ProjectUses {
  /** How many things have the name, in all the files. */
  found: number;
  diagnostics: readonly Diagnostic[];
}

/**
 * Finds what uses the functions and the data with a name, in some files of a project. When the user gave the name to a function of a
 * library, the programs that import it by another one use it too. `take` gets the uses of one file at a time, because a file can
 * need gigabytes.
 */
export async function findProjectUses(project: Project, paths: readonly string[], name: string, folders: Folders, take: (uses: FileUses) => void): Promise<ProjectUses> {
  const diagnostics: Diagnostic[] = [];
  const open = async (path: string) => {
    const opened = await openFile(path, folders, project);
    const problem = "problem" in opened ? opened.problem : opened.image.edits.refusal; // such as a file that changed
    if (problem !== null) diagnostics.push({ part: path, problem });
    return "problem" in opened ? null : opened;
  };
  const usesAt = (image: OpenImage, at: Address) => {
    const place = locate(image, at);
    return place ? findUses(image, place) : [];
  };
  const everywhere = libraryPlaces({ ...project, libraries: [] });
  const defined = new Set<string>(); // the path and the address of each one
  const keyOf = (path: string, at: Address) => `${at} ${path}`;
  for (const path of everywhere) {
    const file = await open(path);
    if (!file) continue;
    const { names, functions, memory, image } = file.image;
    if (image.imports.length === 0) for (const _ of functions.discover()); // a static program has the functions of its libraries without a name
    const own = names.find(name).filter((at) => memory.mappingOf(at) && !functions.importAt(at) && !functions.importInSlot(at));
    for (const at of own) defined.add(keyOf(path, at));
    if (own.length === 0 || !paths.includes(path)) continue;
    for (const _ of functions.discover());
    await file.saveAnalysis(); // without it, the next command only takes longer
    for (const address of own) take({ path, image: file.image, target: { kind: "linked", target: { path, address } }, uses: usesAt(file.image, address) });
  }

  const reader = new LibraryReader();
  const scopes = new Map<string, LinkScope>();
  for (const path of everywhere) {
    const scope = await LinkScope.open(path, libraryPlaces(project), reader);
    if ("problem" in scope) diagnostics.push({ part: path, ...scope });
    else scopes.set(path, scope);
  }
  const isWanted = (imported: Import, link: ImportLink) => imported.name === name || imported.sourceName === name || (link.kind === "linked" && defined.has(keyOf(link.target.path, link.target.address)));
  let imports = 0;
  for (const path of paths) {
    const read = await reader.read(path);
    const own = scopes.get(path);
    if ("problem" in read || !own) continue;
    const loadedBy = [...scopes.values()].filter((scope) => scope.libraries.some((library) => library.kind === "found" && library.path === path));
    const wanted = read.image.imports.flatMap((imported) => linksOf(imported, own, loadedBy).filter((link) => isWanted(imported, link)).map((link) => ({ imported, link })));
    if (wanted.length === 0) continue;
    imports += wanted.length;
    const file = await open(path);
    if (!file) continue;
    for (const _ of file.image.functions.discover());
    await file.saveAnalysis();
    for (const { imported, link } of wanted) {
      const [at] = imported.slots.length > 0 ? imported.slots : file.image.names.find(imported.name);
      take({ path, image: file.image, target: link, uses: at === undefined ? [] : usesAt(file.image, at) });
    }
  }
  return { found: defined.size + imports, diagnostics };
}

/** Where an import can go. The system looks for it first in the program that loads the library, and each program can have another one. */
function linksOf(imported: Import, own: LinkScope, loadedBy: readonly LinkScope[]): readonly ImportLink[] {
  const found = new Map<string, ImportLink>();
  for (const scope of loadedBy) {
    const link = scope.link(imported);
    if (link.kind === "linked") found.set(`${link.target.address} ${link.target.path}`, link);
  }
  return found.size > 0 ? [...found.values()] : [own.link(imported)];
}
