import { type AddedFile, addFiles, countWaiting, discardEdits, type Folders, type ListedFile, listFiles, NO_OPTIONS, openProject, type Project, realPath, type StackView, startFindUses, startUpdate, type UpdateAnswer, type UsesSearch } from "../../engine/index.ts";
import type { Address } from "../../shared/index.ts";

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
    return this.fileAt(path) !== undefined;
  }

  private fileAt(path: string) {
    return this.now.files.find((file) => file.path === realPath(path));
  }

  /** How many edits of earlier versions of a file did not go to this one. */
  countWaiting(path: string): number {
    const file = this.fileAt(path);
    return file ? countWaiting(this.last, file) : 0;
  }

  /** Takes the new version of a file, and gives it the edits of the ones before where the place is sure. */
  updateFile(path: string): Promise<UpdateAnswer> {
    return startUpdate(this.last, this.fileAt(path)!, this.folders);
  }

  /** Finds what uses the thing at an address, in all the files. */
  findUses(path: string, address: Address, onFound: (view: StackView) => void): UsesSearch {
    return startFindUses(this.now, { path: realPath(path), address }, this.folders, onFound);
  }

  /** Stops looking for a place for an edit of an earlier version. */
  discard(id: number): { problem: string } | null {
    const result = discardEdits(this.now, [id]);
    return "problem" in result ? result : null;
  }

  /** Adds a file with its edits. */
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
