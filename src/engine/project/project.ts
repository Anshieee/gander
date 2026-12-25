import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { quoteWord } from "../../debugger/index.ts";
import { EditFile } from "../edits/editFile.ts";
import { pathFrom, shortPath } from "./pathFrom.ts";

/** `earlier`: the hashes that the file had before. The edits of those versions are still in the project. */
export interface ProjectFile { path: string; hash: string; earlier: readonly string[] }

/** What the commands use without asking again. `libraries`: files and folders. `headers`: folders. `macros`: such as `WIDTH=8`. */
export interface ProjectOptions { libraries: readonly string[]; headers: readonly string[]; macros: readonly string[] }

/** A folder with the work of the user about some files. All the paths are absolute here. */
export interface Project extends ProjectOptions { folder: string; files: readonly ProjectFile[] }

export const NO_OPTIONS: ProjectOptions = { libraries: [], headers: [], macros: [] };

/** What to do when a file of a project is not at its path. */
export const NOT_THERE = "it is not there. When it is at another path: gander project add <path>";

const NAME = "gander.json";
const VERSION = 1;

export const editsOf = (folder: string) => join(folder, "edits.db");

/** The nearest folder that is a project: this one, or one above. */
export function findProject(from: string): string | null {
  for (let folder = resolve(from); ; folder = dirname(folder)) {
    if (existsSync(join(folder, NAME))) return folder;
    if (folder === dirname(folder)) return null;
  }
}

/** Reads a project, which can come from another person. */
export function openProject(folder: string): Project | { problem: string } {
  const path = join(folder, NAME);
  if (!existsSync(path)) return { problem: `${folder} is not a project. To make it one: gander project new ${quoteWord(folder)}` };
  // With a link, the work would go to a file that has nothing to do with the project.
  if (lstatSync(editsOf(folder), { throwIfNoEntry: false })?.isFile() === false) return { problem: `${editsOf(folder)} is not a file` };
  let saved: unknown;
  try {
    saved = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const { version, files, libraries, headers, macros } = (saved ?? {}) as Record<string, unknown>;
  if (typeof version === "number" && version > VERSION) return { problem: `a newer gander wrote ${path}` };
  if (version !== VERSION || !Array.isArray(files) || !files.every(isFile) || ![libraries, headers, macros].every(isTexts)) return { problem: `${path} is damaged, or it is not from gander` };
  const root = realpathSync(folder);
  const absolute = (paths: unknown) => (paths as string[]).map((each) => resolve(root, each));
  return { folder: root, files: files.map(({ path, hash, earlier }) => ({ path: resolve(root, path), hash, earlier })), libraries: absolute(libraries), headers: absolute(headers), macros: macros as string[] };
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");
const isHash = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const isFile = (value: unknown): value is ProjectFile => {
  const { path, hash, earlier } = (value ?? {}) as Record<string, unknown>;
  return typeof path === "string" && isHash(hash) && Array.isArray(earlier) && earlier.every(isHash);
};

/** Makes a folder a project. */
export function makeProject(folder: string, options: ProjectOptions): Project | { problem: string } {
  if (existsSync(join(folder, NAME))) return { problem: `${folder} is a project already` };
  mkdirSync(folder, { recursive: true });
  const project = { folder: realpathSync(folder), files: [], ...options };
  write(project);
  return changeProject(project.folder, (made) => made); // makes the file of the edits too
}

/** Changes what the project has on the disk. Another gander waits until this one ends. */
export function changeProject(folder: string, change: (project: Project) => Project): Project | { problem: string } {
  return new EditFile(editsOf(folder), "").write(() => {
    const project = openProject(folder);
    if ("problem" in project) return project;
    const changed = change(project);
    write(changed);
    return changed;
  });
}

function write({ folder, files, libraries, headers, macros }: Project): void {
  const inside = (path: string) => pathFrom(folder, path);
  const saved = { version: VERSION, files: files.map((file) => ({ ...file, path: inside(file.path) })), libraries: libraries.map(inside), headers: headers.map(inside), macros };
  // Another gander can read it, so it changes in one step.
  const temporary = join(folder, `.${NAME}.${process.pid}`);
  writeFileSync(temporary, `${JSON.stringify(saved, null, 2)}\n`);
  renameSync(temporary, join(folder, NAME));
}

/** The path of a file without the links to its folder, because the folder of a project has none either. */
export const realPath = (path: string) => (existsSync(dirname(path)) ? join(realpathSync(dirname(path)), basename(path)) : resolve(path));

/** The files that a name such as `httpd` or `sbin/httpd` means. The whole path means only one. */
export function filesNamed({ folder, files }: Project, name: string): readonly ProjectFile[] {
  const whole = files.filter(({ path }) => path === realPath(name) || shortPath(folder, path) === name);
  return whole.length > 0 ? whole : files.filter(({ path }) => path.endsWith(`/${name}`));
}

/** Where the libraries of a program of the project can be: its other files, and then the places that the user gave. */
export const libraryPlaces = ({ files, libraries }: Project): readonly string[] => [...files.map(({ path }) => path).filter((path) => existsSync(path)), ...libraries];

/** Takes a file out of the project. Its edits stay there. */
export const removeFile = ({ folder }: Project, { path }: ProjectFile) => changeProject(folder, (project) => ({ ...project, files: project.files.filter((file) => file.path !== path) }));

/** Why the edits of a file that is not in the project cannot change, and what to do. */
export function whyOutside({ folder, files }: Project, path: string): string {
  const command = (action: string) => `gander project ${action} ${quoteWord(path)} --project ${quoteWord(folder)}`;
  if (files.some((file) => file.path === realPath(path))) return `it changed after it was added to the project ${folder}, so its names and comments from before are not here. To give them to this version: ${command("update")}`;
  return `it is not in the project ${folder}. To write about it: ${command("add")}`;
}
