import { existsSync } from "node:fs";
import { EditFile } from "../edits/editFile.ts";
import { hashOf } from "../storage/hash.ts";
import { editsOf, type Project, type ProjectFile } from "./project.ts";

/** A file of a project, without a look at what it has now. */
export interface ListedFile { file: ProjectFile; isThere: boolean; edits: number }

/** What happened to a file of a project since it was added. */
export interface FileState { file: ProjectFile; state: "same" | "changed" | "notFound"; edits: number }

export function listFiles({ folder, files }: Project): readonly ListedFile[] {
  const counts = new EditFile(editsOf(folder), "").counts();
  return files.map((file) => ({ file, isThere: existsSync(file.path), edits: counts.get(file.hash) ?? 0 }));
}

export async function fileStates(project: Project): Promise<readonly FileState[]> {
  const states: FileState[] = [];
  for (const { file, isThere, edits } of listFiles(project)) { // one at a time, because each can have gigabytes
    const state = !isThere ? "notFound" : (await hashOf(await Bun.file(file.path).bytes())) === file.hash ? "same" : "changed";
    states.push({ file, state, edits });
  }
  return states;
}
