import { type AddedFile, addFiles, type Folders, type ListedFile, listFiles, NO_OPTIONS, openProject, type Project, realPath } from "../../engine/index.ts";

/** The project of the user on the disk, which other ganders can change too. */
export class OwnProject {
  constructor(private last: Project, private readonly folders: Folders) {}

  get folder(): string {
    return this.last.folder;
  }

  /** What it has now. When somebody damaged it meanwhile, what it had before. */
  get now(): Project {
    const read = openProject(this.last.folder);
    if (!("problem" in read)) this.last = read;
    return this.last;
  }

  get files(): readonly ListedFile[] {
    return listFiles(this.now);
  }

  has(path: string): boolean {
    return this.last.files.some((file) => file.path === realPath(path));
  }

  /** Adds a file with its edits, or its new version. */
  async addFile(path: string): Promise<AddedFile | { problem: string }> {
    const result = await addFiles(this.last, [path], NO_OPTIONS, false, this.folders);
    if ("problem" in result) return result;
    return result.added[0] ?? { problem: result.diagnostics[0]!.problem };
  }

  /** Remembers a file or a folder where the libraries are. */
  async addLibraries(place: string): Promise<{ problem: string } | null> {
    const result = await addFiles(this.last, [], { ...NO_OPTIONS, libraries: [place] }, false, this.folders);
    return "problem" in result ? result : null;
  }
}
