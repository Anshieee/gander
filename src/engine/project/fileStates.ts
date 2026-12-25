import { existsSync } from "node:fs";
import { EditFile } from "../edits/editFile.ts";
import { hashOf } from "../storage/hash.ts";
import { editsOf, type Project, type ProjectFile } from "./project.ts";

/** What happened to a file of a project since it was added. */
export interface FileState { file: ProjectFile; state: "same" | "changed" | "notFound"; edits: number }

export async function fileStates({ folder, files }: Project): Promise<readonly FileState[]> {
  const counts = new EditFile(editsOf(folder), "").counts();
  const states: FileState[] = [];
  for (const file of files) { // one at a time, because each can have gigabytes
    const state = !existsSync(file.path) ? "notFound" : (await hashOf(await Bun.file(file.path).bytes())) === file.hash ? "same" : "changed";
    states.push({ file, state, edits: counts.get(file.hash) ?? 0 });
  }
  return states;
}
