import { existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { dirname, join } from "node:path";

/** What gander keeps about a program and its libraries. It never copies the files. */
export interface SavedProject {
  program: string;
  /** The files and folders where the libraries can be. */
  places: readonly string[];
  /** The hash of each file that the user opened, by its path. */
  files: Readonly<Record<string, string>>;
}

/** A program has the same project after it is built again, so its path names the project. */
const pathOf = (folder: string, program: string) => join(folder, "projects", `${new Bun.CryptoHasher("sha256").update(program).digest("hex")}.json`);

/** The project of a program, which is empty the first time. It leaves out the places that are not there now. */
export async function readProject(folder: string, program: string): Promise<SavedProject> {
  const path = pathOf(folder, program);
  if (!existsSync(path)) return { program, places: [], files: {} };
  const saved = JSON.parse(await readFile(path, "utf8")) as SavedProject;
  return { ...saved, places: saved.places.filter((place) => existsSync(place)) };
}

export async function writeProject(folder: string, project: SavedProject): Promise<void> {
  const path = pathOf(folder, project.program);
  await mkdir(dirname(path), { recursive: true });
  // Another gander can read it, so it changes in one step.
  const temporary = `${path}.${process.pid}`;
  await Bun.write(temporary, JSON.stringify(project, null, 2));
  await rename(temporary, path);
}
