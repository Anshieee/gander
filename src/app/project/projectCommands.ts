import { existsSync } from "node:fs";
import { addFiles, type AddedFile, codePlaceText, filesNamed, fileStates, type FileState, findProject, type LeftEdit, makeProject, openProject, shortPath, type Project, type ProjectOptions, realPath, removeFile, type UpdatedFile, updateFile, userFolders } from "../../engine/index.ts";
import { type Diagnostic, hex } from "../../shared/index.ts";
import type { Values } from "../cli/arguments.ts";
import type { OptionName } from "../cli/options.ts";
import type { Problem } from "../commands/command.ts";
import { Item, type Report, type Row, type Rows } from "../output.ts";

interface Action {
  usage: string;
  summary: string;
  options: readonly OptionName[];
  run(words: readonly string[], values: Values, diagnostics: Diagnostic[]): Promise<Rows | Report | Problem>;
}

const OPTIONS: readonly OptionName[] = ["libraries", "headers", "define"];

/** What comes after `gander project`. The empty one shows the project. */
export const PROJECT_ACTIONS: Record<string, Action> = {
  "": {
    usage: "gander project", options: [],
    summary: "the files of the project, how many edits each one has, and which ones changed or are not there",
    run: async (_, values) => withProject(values, async (project) => describe(project, await fileStates(project))),
  },
  new: {
    usage: "gander project new [folder]", options: OPTIONS,
    summary: "makes a folder a project, and remembers the options for its commands",
    run: async ([given, ...more], values) => {
      if (more.length > 0) return { problem: `${more[0]} is too much: ${PROJECT_ACTIONS.new!.usage}` };
      const options = optionsOf(values);
      const project = "problem" in options ? options : makeProject(given ?? values.project ?? ".", options);
      return "problem" in project ? project : describe(project, []);
    },
  },
  add: {
    usage: "gander project add <file>...", options: [...OPTIONS, "copy"],
    summary: "adds files with the edits that they have, or options. Also a file that changed or that is at another path now",
    run: (files, values, diagnostics) => withProject(values, async (project) => {
      const options = optionsOf(values);
      if ("problem" in options) return options;
      if (files.length === 0 && Object.values(options).every((each) => each.length === 0)) return { problem: `write a file or an option: ${PROJECT_ACTIONS.add!.usage}` };
      const result = await addFiles(project, files, options, values.copy ?? false, userFolders());
      if ("problem" in result) return result;
      if (files.length > 0 && result.added.length === 0) return { problem: result.diagnostics.map(({ part, problem }) => `${part}: ${problem}`).join("\n") };
      diagnostics.push(...result.diagnostics);
      return files.length > 0 ? result.added.map((file) => addedRow(project, file)) : describe(result.project, await fileStates(result.project));
    }),
  },
  update: {
    usage: "gander project update [file [new file]]", options: [],
    summary: "gives a file that was built again the edits of the version before, where the place is sure, and lists the others. Without a file, all of them",
    run: ([name, next, ...more], values, diagnostics) => withProject(values, async (project) => {
      if (more.length > 0) return { problem: `${more[0]} is too much: ${PROJECT_ACTIONS.update!.usage}` };
      const file = name === undefined ? null : fileNamed(project, name) ?? { problem: `there is no ${name} in the project ${project.folder}` };
      if (file && "problem" in file) return file;
      const files: Item[] = [];
      const left: Item[] = [];
      for (const each of file ? [file] : project.files) { // one at a time, because each can need gigabytes
        const result = await updateFile(project, each, next ?? each.path, userFolders());
        if ("problem" in result && file) return result;
        if ("problem" in result) {
          diagnostics.push({ part: each.path, problem: result.problem });
          continue;
        }
        const path = shortPath(project.folder, result.path);
        files.push(new Item({ path, moved: result.moved, left: result.left.length }, `${path}  ${countText(result.moved)} moved, ${result.left.length} without a sure place`));
        left.push(...result.left.map((edit) => describeLeft(path, result, edit)));
        diagnostics.push(...result.diagnostics);
      }
      return { length: left.length, report: (start, end) => ({ project: project.folder, files, left: left.slice(start, end), next: left.length === 0 ? null : NEXT }) };
    }),
  },
  remove: {
    usage: "gander project remove <file>", options: [],
    summary: "takes a file out of the project. Its edits stay, and are there when you add it again",
    run: ([name, ...more], values) => withProject(values, async (project) => {
      if (name === undefined || more.length > 0) return { problem: `write one file: ${PROJECT_ACTIONS.remove!.usage}` };
      const file = fileNamed(project, name);
      if (file === null) return { problem: `there is no ${name} in the project ${project.folder}` };
      if ("problem" in file) return file;
      const changed = removeFile(project, file);
      return "problem" in changed ? changed : [{ file: shortPath(project.folder, file.path), result: "removed from the project" }];
    }),
  },
};

/** The project that a command uses. null: there is none. */
export function currentProject({ project }: Values): Project | Problem | null {
  const folder = project ?? findProject(process.cwd());
  return folder === null ? null : openProject(folder);
}

/** The file of the project that has a name such as `httpd`. null: there is none. */
export function fileNamed(project: Project, name: string): Project["files"][number] | Problem | null {
  const [file, ...others] = filesNamed(project, name);
  if (others.length > 0) return { problem: `${others.length + 1} files of the project have the name ${name}. Write more of the path: ${[file!, ...others].map(({ path }) => shortPath(project.folder, path)).join(", ")}` };
  return file ?? null;
}

async function withProject<T>(values: Values, work: (project: Project) => Promise<T>): Promise<T | Problem> {
  const project = currentProject(values);
  if (project === null) return { problem: "there is no project here or in a folder above. To make one: gander project new" };
  return "problem" in project ? project : work(project);
}

function describe(project: Project, states: readonly FileState[]): Report {
  const { folder, libraries, headers, macros } = project;
  const inside = (path: string) => shortPath(folder, path);
  const files = states.map(({ file, state, edits }) => new Item({ path: inside(file.path), state, edits, hash: file.hash, earlier: file.earlier }, `${inside(file.path)}  ${countText(edits)}${STATES[state]}`));
  return {
    length: files.length,
    report: (start, end) => ({ project: folder, libraries: libraries.map(inside), headers: headers.map(inside), macros, files: files.slice(start, end) }),
  };
}

const countText = (edits: number) => `${edits} ${edits === 1 ? "edit" : "edits"}`;
const STATES = {
  same: "",
  changed: ". It changed after it was added. gander project update gives its edits to the new version",
  notFound: ". It is not there. gander project add knows it at its new path",
} as const satisfies Record<FileState["state"], string>;

const NEXT = "give a function or data its old name with gander rename, and update again. The rest of its edits then go with it";

function describeLeft(path: string, { image }: UpdatedFile, { edit, before, why, candidates }: LeftEdit): Item {
  const places = candidates.map((at) => ({ address: hex(at), place: codePlaceText(image!, at) }));
  return new Item(
    { path, kind: edit.kind, value: edit.value, by: edit.by, address: hex(edit.address), place: before, why, candidates: places },
    `${path}  ${edit.kind} ${JSON.stringify(edit.value)}, which was at ${hex(edit.address)}${edit.kind === "name" ? "" : ` ${before}`}: ${why}${places.length > 0 ? `. Look at ${places.map(({ place }) => place).join(", ")}` : ""}`,
  );
}

const RESULTS = {
  added: "added", newVersion: "new version. gander project update moves the edits to it",
  newPath: "it has a new path", alreadyThere: "it was there already",
} as const satisfies Record<AddedFile["as"], string>;

const addedRow = ({ folder }: Project, { path, as, edits, copied }: AddedFile): Row => ({ file: shortPath(folder, path), result: RESULTS[as], edits, copied });

/** Where they are now, whatever folder a later command starts in. */
function optionsOf({ libraries = [], headers = [], define = [] }: Values): ProjectOptions | Problem {
  const missing = [...libraries, ...headers].find((path) => !existsSync(path));
  if (missing !== undefined) return { problem: `there is no file or folder ${missing}` };
  return { libraries: libraries.map(realPath), headers: headers.map(realPath), macros: define };
}
