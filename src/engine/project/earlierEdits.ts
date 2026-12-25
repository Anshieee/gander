import { type Edit, EditFile } from "../edits/editFile.ts";
import { Edits } from "../edits/edits.ts";
import { currentEdits } from "../versions/moveEdits.ts";
import { editsOf, type Project, type ProjectFile } from "./project.ts";

/** What identifies an edit in all the versions. A move changes only its address. */
const identityOf = (edit: Edit) => JSON.stringify([edit.kind, edit.time, edit.by, edit.value, "name" in edit ? edit.name : null]);

/** The edits of each earlier version of a file that no newer one had and nobody discarded, the newest version first. Those that a newer one had can be gone from there because the user took them away. */
export function earlierEdits({ folder }: Project, { hash, earlier }: ProjectFile): readonly { version: string; edits: readonly Edit[] }[] {
  const read = (version: string) => new Edits(new EditFile(editsOf(folder), version));
  const now = read(hash);
  const had = new Set(now.history.map(identityOf));
  const names = new Set([...now.names.values()].map(({ value }) => value));
  const types = new Set(now.history.map((edit) => (edit.kind === "type" ? edit.name : null)));
  const isThere = (edit: Edit) => (edit.kind === "name" ? names.has(edit.value) : edit.kind === "type" && types.has(edit.name)); // the user put it by hand
  return earlier.toReversed().map((version) => {
    const old = read(version);
    const edits = currentEdits(old).filter((edit) => !edit.discarded && !had.has(identityOf(edit)) && !isThere(edit));
    for (const edit of old.history) had.add(identityOf(edit));
    return { version, edits };
  });
}
