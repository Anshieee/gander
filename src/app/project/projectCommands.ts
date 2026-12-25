import { existsSync } from "node:fs";
import { addFiles, type AddedFile, candidateTexts, countWaiting, discardEdits, filesNamed, fileStates, type FileState, findProject, makeProject, NOT_THERE, openProject, type Project, type ProjectOptions, realPath, removeFile, restoreEdits, shortPath, type UnplacedEdit, updateFile, userFolders } from "../../engine/index.ts";
import { type Diagnostic, hex } from "../../shared/index.ts";
import type { Values } from "../cli/arguments.ts";
import type { OptionName } from "../cli/options.ts";
import type { Problem } from "../commands/command.ts";
import { Item, type Report, type Row, type Rows } from "../output.ts";

/** `project`: the one that the answer is about. */
interface Done { project: Project; answer: Rows | Report }

interface Action {
  /** The words after its name, as in a command. */
  args: string;
  summary: string;
  options: readonly OptionName[];
  run(words: readonly string[], values: Values, diagnostics: Diagnostic[]): Promise<Done | Problem>;
}

const OPTIONS: readonly OptionName[] = ["libraries", "headers", "define"];

/** What comes after `gander project`. The empty one shows the project. */
export const PROJECT_ACTIONS: Record<string, Action> = {
  "": {
    args: "", options: [],
    summary: "the files of the project, how many edits each one has, and which ones changed or are not there",
    run: async (_, values) => withProject(values, async (project) => ({ project, answer: describe(project, await fileStates(project)) })),
  },
  new: {
    args: "[folder]", options: OPTIONS,
    summary: "makes a folder a project, and remembers the options for its commands",
    run: async ([given], values) => {
      const options = optionsOf(values);
      const project = "problem" in options ? options : makeProject(given ?? values.project ?? ".", options);
      return "problem" in project ? project : { project, answer: describe(project, []) };
    },
  },
  add: {
    args: "[file ...]", options: [...OPTIONS, "copy"],
    summary: "adds files with the edits that they have, or options. Also a file that is at another path now",
    run: (files, values, diagnostics) => withProject(values, async (before) => {
      const options = optionsOf(values);
      if ("problem" in options) return options;
      if (files.length === 0 && Object.values(options).every((each) => each.length === 0)) return { problem: `write a file or an option: ${actionUsage("add")}` };
      const result = await addFiles(before, files, options, values.copy ?? false, userFolders());
      if ("problem" in result) return result;
      const { project, added } = result;
      if (files.length > 0 && added.length === 0) return { problem: result.diagnostics.map(({ part, problem }) => `${part}: ${problem}`).join("\n") };
      diagnostics.push(...result.diagnostics);
      return { project, answer: files.length > 0 ? added.map((file) => addedRow(project, file)) : describe(project, await fileStates(project)) };
    }),
  },
  update: {
    args: "[file] [new file]", options: [],
    summary: "takes the new version of a file that was built again, gives it the edits of the one before where the place is sure, and lists the others. Without a file, all of them",
    run: ([name, next], values, diagnostics) => withProject(values, async (project) => {
      const file = name === undefined ? null : oneFile(project, name);
      if (file && "problem" in file) return file;
      const files: Item[] = [];
      const left: Item[] = [];
      for (const each of file ? [file] : project.files) { // one at a time, because each can need gigabytes
        const path = next ?? each.path;
        const result = next === undefined && !existsSync(path) ? { problem: NOT_THERE } : await updateFile(project, each, path, userFolders());
        const short = shortPath(project.folder, "problem" in result ? path : result.path);
        if ("problem" in result) {
          if (file) return { problem: `${short}: ${result.problem}` };
          diagnostics.push({ part: short, problem: result.problem });
          continue;
        }
        files.push(new Item({ file: short, moved: result.moved, left: result.left.length }, `${short}  ${countText(result.moved)} moved, ${result.left.length} without a sure place`));
        left.push(...result.left.map((edit) => describeLeft(short, edit)));
        diagnostics.push(...result.diagnostics.map(({ problem }) => ({ part: short, problem })));
      }
      return { project, answer: { length: left.length, report: (start, end) => ({ files, left: left.slice(start, end), next: left.length === 0 ? null : NEXT }) } };
    }),
  },
  discard: {
    args: "<edit ...>", options: [],
    summary: "stops looking for a place for edits of earlier versions, by the numbers that update gives them. They stay in their versions",
    run: (words, values) => withProject(values, async (project) => {
      const wrong = words.find((word) => !/^[0-9]+$/.test(word));
      if (wrong !== undefined) return { problem: `${wrong} is not the number of an edit. ${WHERE_NUMBERS}` };
      const discarded = discardEdits(project, words.map(Number));
      if ("problem" in discarded) return { problem: `${discarded.problem}. ${WHERE_NUMBERS}` };
      return { project, answer: discarded.map(({ path, edit }) => ({ file: shortPath(project.folder, path), edit: edit.id, kind: edit.kind, value: edit.value, result: "discarded" })) };
    }),
  },
  restore: {
    args: "<file>", options: [],
    summary: "takes back all that was discarded of a file, so that update looks for a place again",
    run: ([name], values) => withProject(values, async (project) => {
      const file = oneFile(project, name!);
      if ("problem" in file) return file;
      return { project, answer: [{ file: shortPath(project.folder, file.path), restored: restoreEdits(project, file) }] };
    }),
  },
  remove: {
    args: "<file>", options: [],
    summary: "takes a file out of the project. Its edits stay, and are there when you add it again",
    run: ([name], values) => withProject(values, async (project) => {
      const file = oneFile(project, name!);
      if ("problem" in file) return file;
      const changed = removeFile(project, file);
      return "problem" in changed ? changed : { project: changed, answer: [{ file: shortPath(project.folder, file.path), result: "removed from the project" }] };
    }),
  },
};

export const actionUsage = (name: string) => ["gander project", name, PROJECT_ACTIONS[name]!.args].filter((part) => part !== "").join(" ");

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

const oneFile = (project: Project, name: string) => fileNamed(project, name) ?? { problem: `there is no ${name} in the project ${project.folder}` };

async function withProject<T>(values: Values, work: (project: Project) => Promise<T>): Promise<T | Problem> {
  const project = currentProject(values);
  if (project === null) return { problem: "there is no project here or in a folder above. To make one: gander project new" };
  return "problem" in project ? project : work(project);
}

function describe(project: Project, states: readonly FileState[]): Report {
  const { folder, libraries, headers, macros } = project;
  const short = (path: string) => shortPath(folder, path);
  const files = states.map(({ file: { path, hash, earlier }, state, edits, waiting, discarded }) => new Item(
    { file: short(path), state, edits, waiting, discarded, hash, earlier },
    `${short(path)}  ${countText(edits)}${waiting > 0 ? `. ${countText(waiting)} of earlier versions: gander project update looks for the place` : ""}${discarded > 0 ? `. ${discarded} discarded: gander project restore takes them back` : ""}${STATES[state]}`,
  ));
  return {
    length: files.length,
    report: (start, end) => ({ files: files.slice(start, end), libraries: libraries.map(short), headers: headers.map(short), macros }),
  };
}

const countText = (edits: number) => `${edits} ${edits === 1 ? "edit" : "edits"}`;
const STATES = {
  same: "",
  changed: ". It changed after it was added: gander project update takes the new version, and moves the edits to it",
  notFound: `. ${NOT_THERE[0]!.toUpperCase()}${NOT_THERE.slice(1)}`,
} as const satisfies Record<FileState["state"], string>;

const NEXT = "give a function or data its old name with gander rename, and update again. The rest of its edits then go with it. For an edit that has no place now: gander project discard <its number>";
const WHERE_NUMBERS = "gander project update shows the numbers of those that wait";

function describeLeft(file: string, unplaced: UnplacedEdit): Item {
  const { edit, before, why, candidates } = unplaced;
  const places = candidates.map(({ address, where }) => ({ address: hex(address), where }));
  return new Item(
    { file, edit: edit.id, kind: edit.kind, value: edit.value, by: edit.by, address: hex(edit.address), where: before, why, candidates: places },
    `${file}  ${edit.kind} ${JSON.stringify(edit.value)} (edit ${edit.id}), which was at ${hex(edit.address)}${edit.kind === "name" ? "" : ` ${before}`}: ${why}${places.length > 0 ? `. Look at ${candidateTexts(unplaced).join(", ")}` : ""}`,
  );
}

const RESULTS = {
  added: "added", newVersion: "new version",
  newPath: "it has a new path", alreadyThere: "it was there already",
} as const satisfies Record<AddedFile["as"], string>;

function addedRow(project: Project, { path, as, edits, copied }: AddedFile): Row {
  const waiting = countWaiting(project, project.files.find((file) => file.path === path)!);
  return { file: shortPath(project.folder, path), result: `${RESULTS[as]}${waiting > 0 ? ". gander project update moves the edits of earlier versions to it" : ""}`, edits, waiting, copied };
}

/** Where they are now, whatever folder a later command starts in. */
function optionsOf({ libraries = [], headers = [], define = [] }: Values): ProjectOptions | Problem {
  const missing = [...libraries, ...headers].find((path) => !existsSync(path));
  if (missing !== undefined) return { problem: `there is no file or folder ${missing}` };
  return { libraries: libraries.map(realPath), headers: headers.map(realPath), macros: define };
}
