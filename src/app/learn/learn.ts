import { existsSync } from "node:fs";
import { forgetLibrary, learnedLibraries, learnLibraries, nameOfLibrary, userFolders } from "../../engine/index.ts";
import type { Values } from "../cli/arguments.ts";
import type { OptionName } from "../cli/options.ts";
import type { Problem } from "../commands/command.ts";
import type { Row, Rows } from "../output.ts";

export const LEARN = {
  usage: "gander learn [libfoo.a ...]",
  summary: "Learns the functions of a library from its archive or object file, to name them in programs without symbols. A new version takes the place of the one before. Without a file, says what it learned",
  options: ["name", "remove"] as readonly OptionName[],
};

/** `gander learn`: about no program, but about what gander knows for all of them. */
export async function learn(words: readonly string[], { name = null, remove = false }: { name?: Values["name"] | null; remove?: boolean }): Promise<Rows | Problem> {
  const folders = userFolders();
  if (remove) {
    const names = name === null ? words.map(nameOfLibrary) : [name];
    if (names.length === 0) return { problem: "write which one: gander learn foo --remove. gander learn shows them" };
    const rows: Row[] = [];
    for (const each of names) rows.push({ library: each, result: await forgetLibrary(each, folders) ? "removed" : "gander did not learn it" });
    return rows;
  }
  if (words.length === 0) {
    if (name !== null) return { problem: `write the file: gander learn libfoo.a --name ${name}` };
    return Object.assign(learnedLibraries(folders).map(({ name, functions }) => ({ library: name, functions })), { ifEmpty: "gander learn libfoo.a teaches a library. The usual ones come with gander" });
  }
  const missing = words.find((path) => !existsSync(path));
  if (missing !== undefined) return { problem: `there is no file ${missing}` };
  const files = name === null ? Map.groupBy(words, nameOfLibrary) : new Map([[name, words]]);
  const learned = [...await learnLibraries(files, folders)];
  if (learned.every(([, functions]) => functions === null)) return { problem: `${words.join(", ")}: it is not an archive such as libfoo.a or an object file such as foo.o with code for x86-64. A program or a .so has no relocations, which say what a linker changes` };
  return learned.map(([library, functions]) => ({ library, functions, result: functions === null ? "it has no code for x86-64" : "learned" }));
}
