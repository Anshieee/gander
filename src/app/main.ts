#!/usr/bin/env bun
import { existsSync, statSync } from "node:fs";
import { type Author, LinkScope, loadDeclarations, openFile, readEdits, spreadDeclarations, userFolders } from "../engine/index.ts";
import { loadImage } from "../loaders/index.ts";
import type { Diagnostic } from "../shared/index.ts";
import { countOf, readArguments, type Values } from "./cli/arguments.ts";
import { commandHelp, generalHelp, unknownCommand, usageOf } from "./cli/help.ts";
import { COMMON, type OptionName, SCREEN } from "./cli/options.ts";
import type { Command, Problem } from "./commands/command.ts";
import { COMMANDS } from "./commands/index.ts";
import { type Report, type Rows, toList, toText } from "./output.ts";
import { runSkill } from "./skill/skill.ts";

async function main(): Promise<number> {
  const given = readArguments(process.argv.slice(2));
  if ("problem" in given) return fail(given.problem);
  const { values, words: [name, path, ...args], used } = given;
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (name === undefined || name === "help" || values.help) {
    const about = name === "help" ? path ?? "" : command ? name ?? "" : "";
    if (about && !Object.hasOwn(COMMANDS, about)) return fail(unknownCommand(about));
    console.log(about ? await commandHelp(about) : generalHelp());
    return 0;
  }
  if (name === "skill") {
    const answer = await runSkill(path === undefined ? [] : [path, ...args]);
    if (typeof answer === "object") return fail(answer.problem);
    console.log(answer);
    return 0;
  }
  if (!command) {
    if (path !== undefined && Object.hasOwn(COMMANDS, path)) return fail(`the command goes first: gander ${[path, name, ...args].join(" ")}`);
    if (path !== undefined || !existsSync(name)) return fail(unknownCommand(name));
    return wrongOption("the screen", used, SCREEN) ?? showFile(name, values.libraries ?? [], values.crash ?? null, values.debug ?? null);
  }
  const wrong = wrongOption(name, used, [...(command.options ?? []), ...COMMON]);
  if (wrong !== null) return wrong;
  const { least, most } = countOf(command.args ?? "");
  if (path !== undefined && !existsSync(path)) {
    const file = args.find(existsSync);
    return fail(`there is no file ${path}${file === undefined ? "" : `. The file goes first: gander ${[name, file, path, ...args.filter((word) => word !== file)].join(" ")}`}`);
  }
  if (path === undefined || args.length < least) return fail(`${name} needs more: ${usageOf(name, command)}\ngander help ${name} says more`);
  if (args.length > most) return fail(`${args[most]} is too much for ${name}: ${usageOf(name, command)}${most > 0 ? ". A text with spaces goes in quotes" : ""}`);
  for (const [option, isRight, what] of NUMBERS) {
    if (values[option] !== undefined && !isRight(Number(values[option]))) return fail(`--${option} needs ${what}, and ${values[option]} is not one`);
  }

  const diagnostics: Diagnostic[] = [];
  const answer = await ask(command, path, args, values, diagnostics);
  if ("problem" in answer) return fail(`${path}: ${answer.problem}`);
  const skip = Number(values.skip ?? 0);
  const end = skip + Number(values.limit ?? answer.usual ?? Infinity);
  const shown = "report" in answer ? [answer.report(skip, end)] : answer.slice(skip, end);
  // One more row says if there are more, when nobody counted them.
  const more = answer.length !== null ? Math.max(0, answer.length - end) : "slice" in answer && answer.slice(end, end + 1).length > 0 ? null : 0;
  if (values.json) {
    console.log(JSON.stringify({ answer: "report" in answer ? shown[0] : shown, more, diagnostics }, null, 2));
    return 0;
  }
  console.log(shown.length === 0 ? `(nothing${"ifEmpty" in answer && answer.ifEmpty && answer.length === 0 ? `. ${answer.ifEmpty}` : ""})` : "report" in answer || command.needs === "process" ? shown.map((row) => toList(row, "report" in answer ? answer.short : [])).join("\n\n") : toText(shown));
  // Not with the answer, because there `gander functions a.out | grep parse` would hide it.
  if (more !== 0) console.error(`(${more === null ? "there is" : more} more. --skip ${end} shows ${more === null ? "it" : "them"})`);
  for (const { part, problem } of diagnostics) console.error(`${part}: ${problem}`);
  return 0;
}

const isCount = (value: number) => Number.isInteger(value) && value > 0;
const NUMBERS = [
  ["seconds", (value: number) => value > 0, "a number over 0"],
  ["stops", isCount, "a whole number over 0"],
  ["limit", isCount, "a whole number over 0"],
  ["skip", (value: number) => value === 0 || isCount(value), "a whole number"],
] as const;

function wrongOption(what: string, used: ReadonlySet<OptionName>, has: readonly OptionName[]): number | null {
  const wrong = [...used].find((option) => !has.includes(option));
  if (wrong === undefined) return null;
  const others = Object.entries(COMMANDS).filter(([, { options }]) => options?.includes(wrong)).map(([name]) => name);
  return fail(`${what} has no option --${wrong}.${others.length > 0 ? ` It is for ${others.join(", ")}.` : ""} ${what} has ${has.map((name) => `--${name}`).join(", ")}`);
}

/** Reads what the command needs of the file, and runs it. */
async function ask(command: Command, path: string, args: readonly string[], values: Values, diagnostics: Diagnostic[]): Promise<Rows | Report | Problem> {
  const author: Author = { by: values.agent ? "agent" : "user", reason: values.reason ?? null };
  const libraries = values.libraries ?? [];
  const seconds = Number(values.seconds ?? 5);
  if (statSync(path).isDirectory()) return { problem: "it is a folder, and gander reads one file" };
  if (command.needs === "edits") return command.run(await readEdits(path, userFolders()), author);
  if (command.needs === "image" || command.needs === "libraries") {
    const result = loadImage(await Bun.file(path).bytes());
    if (result.kind === "unsupported") return { problem: result.reason };
    diagnostics.push(...result.image.diagnostics);
    if (command.needs === "image") return command.run(result.image);
    const scope = await LinkScope.open(path, libraries);
    return "problem" in scope ? scope : command.run(result.image, scope);
  }
  const file = await openFile(path, userFolders());
  if ("problem" in file) return { problem: file.problem };
  for (const _ of file.image.functions.discover());
  const problem = await file.saveAnalysis();
  const undeclared = await loadDeclarations(file.image);
  for (const _ of spreadDeclarations(file.image));
  diagnostics.push(...file.diagnostics, ...(problem ? [{ part: "cache", problem }] : []), ...(undeclared ? [{ part: "declarations", ...undeclared }] : []));
  switch (command.needs) {
    case "process": return command.run(file.image, args, path, libraries, {
      at: values.at ?? [], condition: values.if ?? null, reads: values.read ?? [], stops: Number(values.stops ?? 10), seconds, input: values.stdin ?? null, variables: values.env ?? [],
      serve: values.serve ?? [], send: values.send ?? [], server: values.debug ?? null, record: values.record ?? null, gets: values.get ?? [],
    });
    case "emulator": return command.run(file.image, args, { seconds, results: values.returns ?? [], settings: values.set ?? [] });
    case "code": {
      const answer = await command.run(file.image, args, author, { path, remove: values.remove ?? false, libraries, headers: { folders: values.headers ?? [], macros: values.define ?? [] } });
      const problem = await file.saveTexts();
      if (problem) diagnostics.push({ part: "cache", problem });
      return answer;
    }
  }
}

async function showFile(path: string, places: readonly string[], crashLog: string | null, server: string | null): Promise<number> {
  const missing = places.find((place) => !existsSync(place));
  if (missing !== undefined) return fail(`there is no file or folder ${missing}`);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return fail(`the screen needs a terminal. Without one, use a command. gander help shows them`);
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
  // A file that cannot be read. Anything else is a bug and keeps its trace.
  if (!(error instanceof Error && "code" in error)) throw error;
  const { code, path } = error as NodeJS.ErrnoException;
  process.exitCode = fail(path === undefined ? error.message : code === "ENOENT" ? `there is no file ${path}` : `gander cannot read ${path}: ${error.message}`);
}
