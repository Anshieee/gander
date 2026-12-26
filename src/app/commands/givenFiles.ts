import { realpath, stat } from "node:fs/promises";

const statOf = (path: string) => stat(path).catch(() => null);

/** Why a program cannot get a file as its input. null: it can. It can also be /dev/null, or what `<(...)` of a shell gives. */
export async function whyNotGiven(file: string): Promise<string | null> {
  const found = await statOf(file);
  if (found === null) return `there is no file ${file}`;
  if (found.isDirectory()) return `${file} is a folder, and the program needs a file`;
  // gander copies the input before the program starts, and /dev/zero never ends.
  return found.isCharacterDevice() && await realpath(file) !== "/dev/null" ? `${file} is a device that can have no end. Write what the program needs to a file` : null;
}

/** Only the user gives folders for the libraries. The other places are the files of the project. */
export async function hasFolder(places: readonly string[]): Promise<boolean> {
  return (await Promise.all(places.map(statOf))).some((found) => found?.isDirectory());
}
