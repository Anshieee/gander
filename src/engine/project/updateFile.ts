import type { Diagnostic } from "../../shared/index.ts";
import { loadDeclarations } from "../declarations/declare.ts";
import { type Edit, EditFile } from "../edits/editFile.ts";
import { Edits } from "../edits/edits.ts";
import type { OpenImage } from "../openImage.ts";
import type { Folders } from "../storage/folders.ts";
import { openFile } from "../storage/openFile.ts";
import { currentEdits, type LeftEdit, moveEdits } from "../versions/moveEdits.ts";
import { addFiles } from "./addFiles.ts";
import { openVersion } from "./keptVersions.ts";
import { changeProject, editsOf, type Project, type ProjectFile, realPath } from "./project.ts";

/** `moved`: how many edits the new version got. `image`: null when there was nothing to move. */
export interface UpdatedFile { path: string; moved: number; left: readonly LeftEdit[]; image: OpenImage | null; diagnostics: readonly Diagnostic[] }

const NO_OPTIONS = { libraries: [], headers: [], macros: [] };

/**
 * Gives a file of the project the edits of its earlier versions, where the place is sure. What was moved once does not move again.
 * `newPath`: where the new version is. The project then has that one, and not the old one.
 */
export async function updateFile(project: Project, file: ProjectFile, newPath: string, folders: Folders): Promise<UpdatedFile | { problem: string }> {
  const path = realPath(newPath);
  const added = await addFiles(project, [path], NO_OPTIONS, false, folders);
  if ("problem" in added) return added;
  if (added.diagnostics.length > 0) return { problem: added.diagnostics[0]!.problem };
  const updated = path === file.path ? added.project : changeProject(project.folder, (now) => ({ ...now, files: takePlace(now.files, file, path) }));
  if ("problem" in updated) return updated;
  const { hash, earlier } = updated.files.find((each) => each.path === path)!;
  const left: LeftEdit[] = [];
  const diagnostics: Diagnostic[] = [];
  let moved = 0;
  let image: OpenImage | null = null;
  for (const [i, version] of earlier.toReversed().entries()) { // the newest one first, because its edits are newer
    const newer = [hash, ...earlier.toReversed().slice(0, i)];
    const waiting = notIn(project, version, newer);
    if (waiting.length === 0) continue;
    const old = await openVersion(project.folder, version, folders);
    if (!old) {
      diagnostics.push({ part: path, problem: `${waiting.length} edits are of the version ${version}, and the project has no copy of it to compare. If you have that file: gander project add <its path>, and update again` });
      continue;
    }
    if (!image) {
      const opened = await openFile(path, folders, updated);
      if ("problem" in opened) return opened;
      image = opened.image;
      for (const _ of image.functions.discover());
      await opened.saveAnalysis(); // without it, the next command only takes longer
    }
    const result = moveEdits(waiting, old, image);
    left.push(...result.left);
    moved += write(project, hash, result.moved);
    image.edits.refresh();
  }
  const undeclared = image && moved > 0 ? await loadDeclarations(image) : null; // keeps what the compiler makes, so that the next command does not need it
  if (undeclared) diagnostics.push({ part: path, ...undeclared });
  return { path, moved, left, image, diagnostics };
}

/** The file at `path` is the new version of another one of the list. */
function takePlace(files: readonly ProjectFile[], old: ProjectFile, path: string): readonly ProjectFile[] {
  const next = files.find((file) => file.path === path)!;
  const earlier = [...new Set([...old.earlier, old.hash, ...next.earlier])].filter((hash) => hash !== next.hash);
  return files.filter((file) => file !== next).map((file) => (file.path === old.path ? { ...next, earlier } : file));
}

/** What identifies an edit in all the versions. A move changes only its address. */
const identityOf = (edit: Edit) => JSON.stringify([edit.kind, edit.time, edit.by, edit.value, "name" in edit ? edit.name : null]);

/** The edits of a version that no newer one had. Those that a newer one had can be gone from there because the user took them away. */
function notIn({ folder }: Project, version: string, newer: readonly string[]): readonly Edit[] {
  const read = (hash: string) => new Edits(new EditFile(editsOf(folder), hash));
  const had = new Set(newer.flatMap((hash) => read(hash).history.map(identityOf)));
  const isThere = new Set([...read(newer[0]!).names.values()].map(({ value }) => value)); // the user put it by hand
  return currentEdits(read(version)).filter((edit) => !had.has(identityOf(edit)) && !(edit.kind === "name" && isThere.has(edit.value)));
}

/** Writes the edits about what the version has none for. Gives how many. */
function write({ folder }: Project, hash: string, edits: readonly Edit[]): number {
  const file = new EditFile(editsOf(folder), hash);
  const subjectOf = (edit: Edit) => `${edit.kind} ${edit.kind === "type" ? edit.name : edit.address}`;
  return file.write(() => {
    const taken = new Set(file.all().map(subjectOf));
    const free = edits.filter((edit) => !taken.has(subjectOf(edit)));
    for (const edit of free) file.add(edit, edit.time);
    return free.length;
  });
}
