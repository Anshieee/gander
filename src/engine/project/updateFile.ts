import { type Address, type Diagnostic, hex } from "../../shared/index.ts";
import { isCorrection } from "../corrections/corrections.ts";
import { loadDeclarations } from "../declarations/declare.ts";
import { type Edit, EditFile, subjectOf } from "../edits/editFile.ts";
import type { OpenImage } from "../openImage.ts";
import type { Folders } from "../storage/folders.ts";
import { type Analysis, type OpenFile, openFile } from "../storage/openFile.ts";
import { codePlaceText } from "../uses/describeUse.ts";
import { type LeftEdit, moveEdits } from "../versions/moveEdits.ts";
import { addFiles } from "./addFiles.ts";
import { earlierEdits } from "./earlierEdits.ts";
import { openVersion } from "./keptVersions.ts";
import { changeProject, editsOf, NO_OPTIONS, type Project, type ProjectFile, realPath } from "./project.ts";

/** An edit that needs the user. `where`: a candidate with its name, such as `sub_4b80`. */
export type UnplacedEdit = Omit<LeftEdit, "candidates"> & { candidates: readonly { address: Address; where: string }[] };

/** The candidates of an edit, as the user reads them. Two functions can have the same name, and then their addresses say which is which. */
export const candidateTexts = ({ candidates }: UnplacedEdit): readonly string[] =>
  candidates.map(({ address, where }) => (candidates.filter((other) => other.where === where).length > 1 ? `${where} ${hex(address)}` : where));

/** `moved`: how many edits the new version got. */
export interface UpdatedFile { path: string; moved: number; left: readonly UnplacedEdit[]; diagnostics: readonly Diagnostic[] }

/**
 * Gives a file of the project the edits of its earlier versions, where the place is sure. What was moved once does not move again.
 * `newPath`: where the new version is. The project then has that one, and not the old one.
 */
export async function updateFile(project: Project, file: ProjectFile, newPath: string, folders: Folders): Promise<UpdatedFile | { problem: string }> {
  const path = realPath(newPath);
  const added = await addFiles(project, [path], NO_OPTIONS, false, folders);
  if ("problem" in added) return added;
  if (added.diagnostics.length > 0) return { problem: added.diagnostics[0]!.problem };
  // A file that only moved has the new path already, and its old one is not in the list.
  const updated = path === file.path || !added.project.files.some((each) => each.path === file.path) ? added.project : changeProject(project.folder, (now) => ({ ...now, files: takePlace(now.files, file, path) }));
  if ("problem" in updated) return updated;
  const next = updated.files.find((each) => each.path === path)!;
  const left: LeftEdit[] = [];
  const diagnostics: Diagnostic[] = [];
  let moved = 0;
  let opened: OpenFile | null = null;
  let image: OpenImage | null = null;
  for (const version of next.earlier.toReversed()) { // the newest one first, because its edits are newer
    const waiting = earlierEdits(updated, next).find((each) => each.version === version)!.edits;
    if (waiting.length === 0) continue;
    const old = await openVersion(project.folder, version, folders);
    if (!old) {
      diagnostics.push({ part: path, problem: `${waiting.length} edits are of the version ${version}, and the project has no copy of it to compare. If you have that file: gander project add <its path>, and update again` });
      continue;
    }
    if (!opened) {
      const now = await openFile(path, folders, updated);
      if ("problem" in now) return now;
      opened = now;
      image = await analyze(now);
    }
    const move = (edits: readonly Edit[], from: OpenImage) => {
      const result = moveEdits(edits, from, image!);
      left.push(...result.left);
      const count = write(project, next.hash, result.moved);
      moved += count;
      image!.edits.refresh();
      return count;
    };
    // The corrections first: they change the functions, and the new version does not have them yet.
    const corrections = waiting.filter(({ kind }) => isCorrection(kind));
    const uncorrected = corrections.length === 0 ? null : await openVersion(project.folder, version, folders, false);
    if (uncorrected && move(corrections, uncorrected) > 0) image = await analyze(opened.openAgain());
    move(waiting.filter(({ kind }) => !isCorrection(kind)), old);
  }
  const undeclared = image && moved > 0 ? await loadDeclarations(image) : null; // keeps what the compiler makes, so that the next command does not need it
  if (undeclared) diagnostics.push({ part: path, ...undeclared });
  return { path, moved, left: left.map((edit) => ({ ...edit, candidates: edit.candidates.map((address) => ({ address, where: codePlaceText(image!, address) })) })), diagnostics };
}

async function analyze({ image, saveAnalysis }: Analysis): Promise<OpenImage> {
  for (const _ of image.functions.discover());
  await saveAnalysis(); // without it, the next command only takes longer
  return image;
}

/** The file at `path` is the new version of another one of the list. */
function takePlace(files: readonly ProjectFile[], old: ProjectFile, path: string): readonly ProjectFile[] {
  const next = files.find((file) => file.path === path)!;
  const earlier = [...new Set([...old.earlier, old.hash, ...next.earlier])].filter((hash) => hash !== next.hash);
  return files.filter((file) => file !== next).map((file) => (file.path === old.path ? { ...next, earlier } : file));
}

/** Writes the edits about what the version has none for, because another gander can write meanwhile. Gives how many. */
function write({ folder }: Project, hash: string, edits: readonly Edit[]): number {
  const file = new EditFile(editsOf(folder), hash);
  return file.write(() => {
    const taken = new Set(file.all().map(subjectOf));
    const free = edits.filter((edit) => !taken.has(subjectOf(edit)));
    for (const edit of free) file.add(edit, edit.time);
    return free.length;
  });
}
