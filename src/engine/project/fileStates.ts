import { existsSync } from "node:fs";
import { EditFile } from "../edits/editFile.ts";
import { hashOf } from "../storage/hash.ts";
import { countDiscarded } from "./discardEdits.ts";
import { earlierEdits } from "./earlierEdits.ts";
import { editsOf, type Project, type ProjectFile } from "./project.ts";

/** A file of a project, without a look at what it has now. */
export interface ListedFile { file: ProjectFile; isThere: boolean; edits: number }

/** What happened to a file of a project since it was added. `waiting`: how many edits of its earlier versions did not go to this one. `discarded`: how many of them do not have to. */
export interface FileState { file: ProjectFile; state: "same" | "changed" | "notFound"; edits: number; waiting: number; discarded: number }

export const countWaiting = (project: Project, file: ProjectFile) => earlierEdits(project, file).reduce((sum, { edits }) => sum + edits.length, 0);

export function listFiles({ folder, files }: Project): readonly ListedFile[] {
  const counts = new EditFile(editsOf(folder), "").counts();
  return files.map((file) => ({ file, isThere: existsSync(file.path), edits: counts.get(file.hash) ?? 0 }));
}

export async function fileStates(project: Project): Promise<readonly FileState[]> {
  const states: FileState[] = [];
  for (const { file, isThere, edits } of listFiles(project)) { // one at a time, because each can have gigabytes
    const state = !isThere ? "notFound" : (await hashOf(await Bun.file(file.path).bytes())) === file.hash ? "same" : "changed";
    states.push({ file, state, edits, waiting: countWaiting(project, file), discarded: countDiscarded(project, file) });
  }
  return states;
}
