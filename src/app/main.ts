#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { type Author, LinkScope, loadDeclarations, openFile, readEdits, spreadDeclarations, userFolders } from "../engine/index.ts";
import { loadImage } from "../loaders/index.ts";
import type { Diagnostic } from "../shared/index.ts";
import { codeCommands } from "./commands/code.ts";
import type { Command, Problem } from "./commands/command.ts";
import { crashCommands } from "./commands/crash.ts";
import { dataCommands } from "./commands/data.ts";
import { declareCommands } from "./commands/declare.ts";
import { editCommands } from "./commands/edits.ts";
import { emulateCommands } from "./commands/emulate.ts";
import { imageCommands } from "./commands/image.ts";
import { linkCommands } from "./commands/links.ts";
import { markCommands } from "./commands/marks.ts";
import { ranCommands } from "./commands/ran.ts";
import { routeCommands } from "./commands/routes.ts";
import { runCommands } from "./commands/run.ts";
import { typeCommands } from "./commands/types.ts";
import { type Rows, toList, toText } from "./output.ts";
import { runSkill } from "./skill/skill.ts";

const COMMANDS: Record<string, Command> = { ...imageCommands, ...linkCommands, ...codeCommands, ...dataCommands, ...typeCommands, ...editCommands, ...declareCommands, ...markCommands, ...emulateCommands, ...runCommands, ...ranCommands, ...crashCommands, ...routeCommands };

const WIDTH = 34;

const USAGE = `gander <file>                     read the file on the screen
gander <file> --crash <log>       read the file next to a crash log
gander <file> --libraries <path>  read the file, and follow its calls into the libraries of a folder
gander <file> --debug <server>    run the program step by step. <server> is qemu, host:port, or a command such as "ssh box gdbserver - ./a.out"
gander <command> <file> [--json]
gander skill                      print the guide for agents
gander skill setup [folder]       put a skill that leads to the guide in ~/.claude/skills or another folder. remove takes it away

${Object.entries(COMMANDS).map(([name, { summary, args = "" }]) => `  ${`${name} ${args}`.padEnd(WIDTH)}${summary}`).join("\n")}

  --json                            print JSON
  --limit <number>                  how many rows to print at most. The answer says how many are left
  --skip <number>                   how many rows to leave out at the start
  --libraries <path>                a folder to search for libraries, such as the root of a firmware image, or one library. It can be there many times
  -I, --headers <folder>            a folder to search for headers, for include. It can be there many times
  -D, --define <name>=<value>       a macro that a header needs, for include. It can be there many times
  --agent                           the edit is by an agent and not by the user. undo and redo then change those edits
  --reason <text>                   why the agent makes the edit
  --seconds <number>                how long emulate and run can take. Without it, 5
  --at <place>                      where run stops: a name, an address, a function of a library such as malloc or libc:malloc, or a system call such as syscall:connect. It can be there many times
  --if <condition>                  only stop there when it is true, such as rdi=5, esi>0x100, rsp+8:4!=0 or rdi=text:hello
  --stops <number>                  how many times run stops at most. Without it, 10
  --read <address>:<bytes>          memory that run shows at each stop, such as rsi:32 or rsp+0x20:8, or instructions, such as rip:20i. It can be there many times
  --stdin <file>                    what the program of run reads from stdin
  --serve <port>=<file>             answers the program of run with the file when it connects to the port of 127.0.0.1. It can be there many times
  --send <port>=<file>              sends the file to the program of run when it listens at the port, and shows its answer. It can be there many times
  --env <name>=<value>              a variable of the environment for the program of run, such as LANG=C. It can be there many times
  --record <file>                   writes which code run runs, and how many times, for the command ran
  --get <path>=<file>               copies a file that the program of run wrote, such as /tmp/out=out.bin, when it ends. It can be there many times
  --returns <name>=<number>         what an import gives back in emulate, such as getpid=5. It can be there many times
  --set <address>=<value>           what a global variable has before emulate runs, such as count=3 or 0x4020=bytes:00ff. It can be there many times
`;

const OPTIONS = { help: { type: "boolean", short: "h" }, crash: { type: "string" }, debug: { type: "string" }, if: { type: "string" }, json: { type: "boolean", default: false }, limit: { type: "string", default: "Infinity" }, skip: { type: "string", default: "0" }, agent: { type: "boolean", default: false }, reason: { type: "string" }, seconds: { type: "string", default: "5" }, returns: { type: "string", multiple: true }, libraries: { type: "string", multiple: true }, headers: { type: "string", multiple: true, short: "I" }, define: { type: "string", multiple: true, short: "D" }, set: { type: "string", multiple: true }, at: { type: "string", multiple: true }, stops: { type: "string", default: "10" }, read: { type: "string", multiple: true }, stdin: { type: "string" }, env: { type: "string", multiple: true }, serve: { type: "string", multiple: true }, send: { type: "string", multiple: true }, record: { type: "string" }, get: { type: "string", multiple: true } } as const;

async function main(): Promise<number> {
  const { values, positionals: [name, path, ...args] } = parseArgs({ allowPositionals: true, options: OPTIONS });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (name === "skill") {
    const answer = await runSkill(path === undefined ? [] : [path, ...args]);
    if (typeof answer === "object") return fail(answer.problem);
    console.log(answer);
    return 0;
  }
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (name !== undefined && !command && path === undefined) return showFile(name, values.libraries ?? [], values.crash ?? null, values.debug ?? null);
  if (name !== undefined && !command) return fail(`there is no command ${name}\n\n${USAGE}`);
  if (!command || path === undefined) return fail(USAGE);
  if (!(Number(values.seconds) > 0)) return fail(`${values.seconds} is not a number of seconds`);
  if (!(Number(values.stops) >= 1)) return fail(`${values.stops} is not a number of stops`);

  const limit = Number(values.limit);
  const skip = Number(values.skip);
  if (!(limit > 0 && skip >= 0)) return fail("--limit and --skip need a number of rows");

  const author: Author = { by: values.agent ? "agent" : "user", reason: values.reason ?? null };
  const diagnostics: Diagnostic[] = [];
  let rows: Rows | Problem;
  if (command.needs === "image" || command.needs === "libraries") {
    const result = loadImage(await Bun.file(path).bytes());
    if (result.kind === "unsupported") return fail(`${path}: ${result.reason}`);
    diagnostics.push(...result.image.diagnostics);
    if (command.needs === "image") {
      rows = command.run(result.image);
    } else {
      const scope = await LinkScope.open(path, values.libraries ?? []);
      rows = "problem" in scope ? scope : command.run(result.image, scope);
    }
  } else if (command.needs === "edits") {
    rows = command.run(await readEdits(path, userFolders()), author);
  } else {
    const file = await openFile(path, userFolders());
    if ("problem" in file) return fail(`${path}: ${file.problem}`);
    for (const _ of file.image.functions.discover());
    const problem = await file.saveAnalysis();
    const undeclared = await loadDeclarations(file.image);
    for (const _ of spreadDeclarations(file.image));
    diagnostics.push(...file.diagnostics, ...(problem ? [{ part: "cache", problem }] : []), ...(undeclared ? [{ part: "declarations", ...undeclared }] : []));
    rows = command.needs === "process" ? await command.run(file.image, args, path, values.libraries ?? [], { at: values.at ?? [], condition: values.if ?? null, reads: values.read ?? [], stops: Number(values.stops), seconds: Number(values.seconds), input: values.stdin ?? null, variables: values.env ?? [], serve: values.serve ?? [], send: values.send ?? [], server: values.debug ?? null, record: values.record ?? null, gets: values.get ?? [] })
      : command.needs === "emulator" ? await command.run(file.image, args, { seconds: Number(values.seconds), results: values.returns ?? [], settings: values.set ?? [] }) : await command.run(file.image, args, author, { path, libraries: values.libraries ?? [], headers: { folders: values.headers ?? [], macros: values.define ?? [] } });
  }
  if ("problem" in rows) return fail(`${path}: ${rows.problem}`);
  const shown = rows.slice(skip, skip + limit);
  const more = Math.max(0, rows.length - skip - shown.length);
  if (values.json) {
    console.log(JSON.stringify({ [name!]: shown, more, diagnostics }, null, 2));
  } else {
    console.log(shown.length === 0 ? "(nothing)" : name === "run" ? shown.map(toList).join("\n\n") : shown.length === 1 && (name === "info" || name === "function") ? toList(shown[0]!) : toText(shown));
    if (more > 0) console.log(`(${more} more. --skip ${skip + shown.length} shows them)`);
    for (const { part, problem } of diagnostics) console.error(`${part}: ${problem}`);
  }
  return 0;
}

async function showFile(path: string, places: readonly string[], crashLog: string | null, server: string | null): Promise<number> {
  if (!(await Bun.file(path).exists())) return fail(`there is no command or file ${path}\n\n${USAGE}`);
  const missing = places.find((place) => !existsSync(place));
  if (missing !== undefined) return fail(`there is no file or folder ${missing}`);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return fail(`the screen needs a terminal. Without one, use a command:\n\n${USAGE}`);
  // React is faster in this mode, and in the other one it stops the program when a list of props has a bigint.
  process.env.NODE_ENV = "production";
  // Outside of the folder of gander, Bun compiles JSX for the slower mode, and React does not have the function for it in this one.
  require("react/jsx-dev-runtime").jsxDEV = require("react/jsx-runtime").jsx;
  const { startTui } = await import("../tui/index.ts"); // the other commands start faster without it
  await startTui(path, places, crashLog, server);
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
