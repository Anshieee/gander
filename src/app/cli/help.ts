import { join } from "node:path";
import type { Command } from "../commands/command.ts";
import { COMMANDS, GROUPS } from "../commands/index.ts";
import { LEARN } from "../learn/learn.ts";
import { actionUsage, PROJECT_ACTIONS } from "../project/projectCommands.ts";
import { COMMON, type Option, type OptionName, OPTIONS, SCREEN } from "./options.ts";
import { suggest } from "./suggest.ts";

export const usageOf = (name: string, { args }: Command) => `gander ${name} <file>${args ? ` ${args}` : ""}`;

/** All the commands, in one line for each. */
export function generalHelp(): string {
  const width = Math.max(...Object.entries(COMMANDS).map(([name, { args = "" }]) => `${name} ${args}`.length)) + 2;
  const groups = Object.entries(GROUPS).map(([title, commands]) => `${title}:\n${Object.entries(commands).map(([name, { args = "", summary }]) => `  ${`${name} ${args}`.padEnd(width)}${summary}`).join("\n")}`);
  return `gander <file>                       read the file on the screen
gander                              in a project, choose one of its files to read
gander <command> <file> [arguments] one answer, as text or with --json
gander <command> <folder> [arguments]  the same about all the files of a project there, such as gander strings . password
gander help <command>               its options, with examples
gander project                      the project of this folder: its files, and what you wrote about them. gander help project says more
gander learn [libfoo.a ...]          learn the functions of a library, to name them in programs without symbols. gander help learn says more
gander skill                        print the guide for agents
gander skill setup [folder]         put a skill that leads to the guide in ~/.claude/skills or another folder. remove takes it away

${groups.join("\n\n")}

Options of all commands:
${optionLines(COMMON)}

Options of the screen:
${optionLines(SCREEN.filter((name) => !COMMON.includes(name)))}`;
}

/** What to do with projects. */
export async function projectHelp(): Promise<string> {
  const actions = Object.values(PROJECT_ACTIONS);
  const usages = Object.keys(PROJECT_ACTIONS).map(actionUsage);
  const width = Math.max(...usages.map(({ length }) => length)) + 2;
  return [
    actions.map(({ summary }, i) => `${usages[i]!.padEnd(width)}${summary}`).join("\n"),
    `Options:\n${optionLines([...new Set(actions.flatMap(({ options }) => options)), ...COMMON])}`,
    `Examples:\n${(await readExamples()).filter((example) => example.startsWith("gander project")).map((line) => `  ${line}`).join("\n")}`,
  ].join("\n\n");
}

export async function learnHelp(): Promise<string> {
  return [
    `${LEARN.usage}\n\n${LEARN.summary}`, `Options:\n${optionLines([...LEARN.options, ...COMMON])}`,
    `Examples:\n${(await readExamples()).filter((example) => example.startsWith("gander learn")).map((line) => `  ${line}`).join("\n")}`,
  ].join("\n\n");
}

/** One command, with its options and what the guide does with it. */
export async function commandHelp(name: string): Promise<string> {
  const command = COMMANDS[name]!;
  const examples = (await readExamples()).filter((example) => example.startsWith(`gander ${name} `));
  return [
    `${usageOf(name, command)}\n\n${command.summary}${command.inProject ? ". With a folder of a project for the file, it is about all the files of the project there" : ""}`,
    `Options:\n${optionLines([...(command.options ?? []), ...COMMON])}`,
    ...(examples.length > 0 ? [`Examples:\n${examples.map((line) => `  ${line}`).join("\n")}`] : []),
  ].join("\n\n");
}

export function unknownCommand(name: string): string {
  const near = suggest(name, Object.keys(COMMANDS));
  return `there is no command or file ${name}. ${near.length > 0 ? `Did you mean ${near.join(" or ")}?` : "gander help shows the commands"}`;
}

/** The commands in the guide, so an example is only in one place. */
export async function readExamples(): Promise<string[]> {
  const guide = await Bun.file(join(import.meta.dir, "../skill/guide.md")).text();
  return [...guide.matchAll(/^```sh\n(.*?)^```/gms)].flatMap(([, block]) => block!.split("\n")).filter((line) => line.startsWith("gander "));
}

function optionLines(names: readonly OptionName[]): string {
  const lines = names.map((name) => {
    const { short, value, summary, multiple }: Option = OPTIONS[name];
    return [`${short ? `-${short}, ` : ""}--${name}${value ? ` ${value}` : ""}`, `${summary}${multiple ? ". It can be there many times" : ""}`] as const;
  });
  const width = Math.max(...lines.map(([left]) => left.length)) + 2;
  return lines.map(([left, right]) => `  ${left.padEnd(width)}${right}`).join("\n");
}
