#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { type Author, openFile, readEdits, userFolders } from "../engine/index.ts";
import { loadImage } from "../loaders/index.ts";
import type { Diagnostic } from "../shared/index.ts";
import { codeCommands } from "./commands/code.ts";
import type { Command, Problem } from "./commands/command.ts";
import { dataCommands } from "./commands/data.ts";
import { editCommands } from "./commands/edits.ts";
import { emulateCommands } from "./commands/emulate.ts";
import { imageCommands } from "./commands/image.ts";
import { typeCommands } from "./commands/types.ts";
import { type Row, toList, toText } from "./output.ts";

const COMMANDS: Record<string, Command> = { ...imageCommands, ...codeCommands, ...dataCommands, ...typeCommands, ...editCommands, ...emulateCommands };

const USAGE = `gander <file>                     read the file on the screen
gander <command> <file> [--json]

${Object.entries(COMMANDS).map(([name, { summary, args = "" }]) => `  ${`${name} ${args}`.padEnd(26)}${summary}`).join("\n")}

  --json                    print JSON
  --agent                   the edit is by an agent and not by the user. undo and redo then change those edits
  --reason <text>           why the agent makes the edit
  --seconds <number>        how long emulate can run. Without it, 5
  --returns <name>=<number> what an import gives back in emulate, such as getpid=5. It can be there many times
`;

const OPTIONS = { json: { type: "boolean", default: false }, agent: { type: "boolean", default: false }, reason: { type: "string" }, seconds: { type: "string", default: "5" }, returns: { type: "string", multiple: true } } as const;

async function main(): Promise<number> {
  const { values, positionals: [name, path, ...args] } = parseArgs({ allowPositionals: true, options: OPTIONS });
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (name !== undefined && !command && path === undefined) return showFile(name);
  if (!command || path === undefined) return fail(USAGE);
  if (!(Number(values.seconds) > 0)) return fail(`${values.seconds} is not a number of seconds`);

  const author: Author = { by: values.agent ? "agent" : "user", reason: values.reason ?? null };
  const diagnostics: Diagnostic[] = [];
  let rows: Row[] | Problem;
  if (command.needs === "image") {
    const result = loadImage(await Bun.file(path).bytes());
    if (result.kind === "unsupported") return fail(`${path}: ${result.reason}`);
    diagnostics.push(...result.image.diagnostics);
    rows = command.run(result.image);
  } else if (command.needs === "edits") {
    rows = command.run(await readEdits(path, userFolders()), author);
  } else {
    const file = await openFile(path, userFolders());
    if ("problem" in file) return fail(`${path}: ${file.problem}`);
    for (const _ of file.image.functions.discover());
    const problem = await file.saveAnalysis();
    diagnostics.push(...file.diagnostics, ...(problem ? [{ part: "cache", problem }] : []));
    rows = command.needs === "emulator" ? await command.run(file.image, args, { seconds: Number(values.seconds), results: values.returns ?? [] }) : command.run(file.image, args, author);
  }
  if ("problem" in rows) return fail(`${path}: ${rows.problem}`);
  if (values.json) {
    console.log(JSON.stringify({ [name!]: rows, diagnostics }, null, 2));
  } else {
    console.log(name === "info" ? toList(rows[0]!) : toText(rows));
    for (const { part, problem } of diagnostics) console.error(`${part}: ${problem}`);
  }
  return 0;
}

async function showFile(path: string): Promise<number> {
  if (!(await Bun.file(path).exists())) return fail(`there is no command or file ${path}\n\n${USAGE}`);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return fail(`the screen needs a terminal. Without one, use a command:\n\n${USAGE}`);
  // React is faster in this mode, and in the other one it stops the program when a list of props has a bigint.
  process.env.NODE_ENV = "production";
  const { startTui } = await import("../tui/index.ts"); // the other commands start faster without it
  await startTui(path);
  return 0;
}

function fail(message: string): number {
  console.error(message);
  return 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  // A wrong option or a file that cannot be read. Anything else is a bug and keeps its trace.
  const known = error instanceof Error && "code" in error;
  if (!known) throw error;
  process.exitCode = fail(error.message);
}
