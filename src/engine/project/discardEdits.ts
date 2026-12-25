import { type Edit, EditFile } from "../edits/editFile.ts";
import { earlierEdits } from "./earlierEdits.ts";
import { editsOf, type Project, type ProjectFile } from "./project.ts";

export interface DiscardedEdit { path: string; edit: Edit }

/** Stops looking for a place for some edits of earlier versions. They stay in their versions. `ids`: all of them, or none when one does not wait. */
export function discardEdits(project: Project, ids: readonly number[]): readonly DiscardedEdit[] | { problem: string } {
  const file = new EditFile(editsOf(project.folder), "");
  return file.write(() => {
    const waiting = new Map(project.files.flatMap((each) => earlierEdits(project, each).flatMap(({ edits }) => edits.map((edit) => [edit.id, { path: each.path, edit }] as const))));
    const missing = ids.find((id) => !waiting.has(id));
    if (missing !== undefined) return { problem: `no edit with the number ${missing} waits for a place` };
    for (const id of ids) file.discard(id);
    return ids.map((id) => waiting.get(id)!);
  });
}

const versionsOf = ({ folder }: Project, { earlier }: ProjectFile) => earlier.map((version) => new EditFile(editsOf(folder), version));

/** Looks for a place again for all that was discarded of a file. Gives how many edits. */
export const restoreEdits = (project: Project, file: ProjectFile) => versionsOf(project, file).reduce((sum, version) => sum + version.restore(), 0);

export const countDiscarded = (project: Project, file: ProjectFile) => versionsOf(project, file).reduce((sum, version) => sum + version.countDiscarded(), 0);
