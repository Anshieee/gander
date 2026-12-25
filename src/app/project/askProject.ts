import { existsSync } from "node:fs";
import { basename, sep } from "node:path";
import { findProjectUses, type ImportLink, shortPath, type Project, realPath, userFolders } from "../../engine/index.ts";
import { type Diagnostic, hex } from "../../shared/index.ts";
import { ask } from "../ask.ts";
import type { Values } from "../cli/arguments.ts";
import type { Command, Problem } from "../commands/command.ts";
import { COMMANDS } from "../commands/index.ts";
import { useRow } from "../commands/items.ts";
import { Item, type Report, type Row, type Rows } from "../output.ts";

/** Runs a command about all the files of a project that are in a folder. The one of the project means all of them, also those outside of it. */
export async function askProject(command: Command, folder: string, args: readonly string[], values: Values, project: Project | null, diagnostics: Diagnostic[]): Promise<Rows | Report | Problem> {
  if (command.inProject === undefined) return { problem: `it is a folder, and this command is about one file. Those for all the files of a project: ${Object.entries(COMMANDS).filter(([, { inProject }]) => inProject).map(([name]) => name).join(", ")}` };
  if (project === null) return { problem: "it is a folder that is not in a project. To ask about many files: gander project new" };
  const root = realPath(folder);
  const listed = project.files.map(({ path }) => path).filter((path) => root === project.folder || path.startsWith(root + sep));
  if (listed.length === 0) return { problem: `the project ${project.folder} has no files there` };
  const paths = listed.filter(existsSync);
  for (const path of listed) if (!paths.includes(path)) diagnostics.push({ part: shortPath(project.folder, path), problem: "it is not there. When it is at another path: gander project add <path>" });
  if (command.inProject === "uses") return usesOf(project, paths, args[0]!, diagnostics);

  const rows: Row[] = [];
  const problems: string[] = [];
  const wanted = Number(values.skip ?? 0) + Number(values.limit ?? Infinity);
  let length: number | null = 0;
  for (const path of paths) { // one at a time, because each can need gigabytes
    const file = shortPath(project.folder, path);
    const about: Diagnostic[] = [];
    const answer = await ask(command, path, args, values, project, about);
    diagnostics.push(...about.map(({ part, problem }) => ({ part: part === path ? file : `${file}: ${part}`, problem })));
    if ("problem" in answer) {
      problems.push(`${file}: ${answer.problem}`);
      continue;
    }
    const isOne = "report" in answer;
    // One more says that there are more.
    const some = isOne ? [answer.report(0, Infinity)] : answer.slice(0, wanted - rows.length + 1);
    for (const row of some) rows.push({ file, ...row });
    length = length === null || (!isOne && answer.length === null) ? null : length + (isOne ? 1 : answer.length!);
  }
  if (problems.length === paths.length) return { problem: problems.join("\n") };
  diagnostics.push(...problems.map((problem) => ({ part: "left out", problem })));
  return { length, slice: (start, end) => rows.slice(start, end) };
}

async function usesOf(project: Project, paths: readonly string[], name: string, diagnostics: Diagnostic[]): Promise<Rows | Problem> {
  if (/^(0x)?[0-9]/.test(name)) return { problem: `${name} is an address, and each file has its own ones. Write the file, or a name` };
  const rows: Row[] = [];
  const inside = (path: string) => shortPath(project.folder, path);
  const { found, diagnostics: others } = await findProjectUses(project, paths, name, userFolders(), ({ path, image, target, uses }) => {
    for (const use of uses) rows.push({ file: inside(path), ...useRow(image, use), of: targetItem(target, inside) });
  });
  diagnostics.push(...others.map(({ part, problem }) => ({ part: inside(part), problem })));
  if (found === 0) return { problem: `no file has ${name}. The command search finds names` };
  return Object.assign(rows, { ifEmpty: "The name is there, and nothing uses it" });
}

/** Where the thing is that a file uses. */
function targetItem(link: ImportLink, inside: (path: string) => string): Item {
  switch (link.kind) {
    case "linked": return new Item({ status: link.kind, file: inside(link.target.path), address: hex(link.target.address) }, `${basename(link.target.path)} ${hex(link.target.address)}`);
    case "noAddress": return new Item({ status: link.kind, file: inside(link.path), address: null }, `${basename(link.path)}, for each thread`);
    case "ambiguous": return new Item({ status: link.kind, file: null, address: null }, `one of ${link.candidates.map(inside).join(", ")}`);
    case "libraryNotFound": return new Item({ status: link.kind, file: null, address: null }, `not found: ${link.libraries.join(" or ")}`);
    case "exportNotFound": return new Item({ status: link.kind, file: null, address: null }, "no library has it");
  }
}
