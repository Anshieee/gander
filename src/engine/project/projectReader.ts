import type { Import } from "../../loaders/index.ts";
import type { Diagnostic } from "../../shared/index.ts";
import type { Folders } from "../storage/folders.ts";
import { openFile } from "../storage/openFile.ts";
import { LibraryReader } from "./libraryFiles.ts";
import { type ImportLink, LinkScope } from "./linkScope.ts";
import { libraryPlaces, type Project } from "./project.ts";

export interface LinkedImport { imported: Import; links: readonly ImportLink[] }

type OpenedFile = Exclude<Awaited<ReturnType<typeof openFile>>, { problem: string }>;

/** Reads the files of a project for one question about many of them. It keeps no analysis, because each one can need gigabytes. */
export class ProjectReader {
  /** What it could not read. */
  readonly diagnostics: Diagnostic[] = [];
  private readonly libraries = new LibraryReader();
  private linked: Promise<ReadonlyMap<string, LinkScope>> | null = null;

  constructor(private readonly project: Project, private readonly folders: Folders) {}

  async open(path: string): Promise<OpenedFile | null> {
    const opened = await openFile(path, this.folders, this.project);
    const problem = "problem" in opened ? opened.problem : opened.image.edits.refusal; // such as a file that changed
    if (problem !== null && !this.diagnostics.some((known) => known.part === path && known.problem === problem)) this.diagnostics.push({ part: path, problem });
    return "problem" in opened ? null : opened;
  }

  /** Finds all the functions of a file. */
  async analyze(file: OpenedFile): Promise<void> {
    for (const _ of file.image.functions.discover());
    await file.saveAnalysis(); // without it, the next command only takes longer
  }

  /** The libraries of each file of the project, as if it were the program. */
  scopes(): Promise<ReadonlyMap<string, LinkScope>> {
    return (this.linked ??= this.readScopes());
  }

  private async readScopes(): Promise<ReadonlyMap<string, LinkScope>> {
    const scopes = new Map<string, LinkScope>();
    for (const path of libraryPlaces({ ...this.project, libraries: [] })) {
      const scope = await LinkScope.open(path, libraryPlaces(this.project), this.libraries);
      if ("problem" in scope) this.diagnostics.push({ part: path, ...scope });
      else scopes.set(path, scope);
    }
    return scopes;
  }

  /** The imports of a file, and where each one can go. */
  async importsOf(path: string): Promise<readonly LinkedImport[]> {
    const read = await this.libraries.read(path);
    if ("problem" in read || !(await this.scopes()).has(path)) return []; // the scopes say why
    const link = await this.linkerOf(path);
    return read.image.imports.map((imported) => ({ imported, links: link(imported) }));
  }

  /** Where an import of a file can go. */
  async linksOf(path: string, imported: Import): Promise<readonly ImportLink[]> {
    return (await this.linkerOf(path))(imported);
  }

  /** The system looks for it first in the program that loads the library, and each program can have another one. */
  private async linkerOf(path: string): Promise<(imported: Import) => readonly ImportLink[]> {
    const scopes = await this.scopes();
    const own = scopes.get(path);
    const loadedBy = [...scopes.values()].filter((scope) => scope.libraries.some((library) => library.kind === "found" && library.path === path));
    return (imported) => {
      const found = new Map<string, ImportLink>();
      for (const scope of loadedBy) {
        const link = scope.link(imported);
        if (link.kind === "linked") found.set(`${link.target.address} ${link.target.path}`, link);
      }
      return found.size > 0 ? [...found.values()] : own ? [own.link(imported)] : [];
    };
  }
}
