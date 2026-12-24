#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { loadImage } from "../loaders/index.ts";
import { codeCommands } from "./commands/code.ts";
import type { Command } from "./commands/command.ts";
import { imageCommands } from "./commands/image.ts";
import { toList, toText } from "./output.ts";

const COMMANDS: Record<string, Command> = { ...imageCommands, ...codeCommands };

const USAGE = `gander <command> <file> [--json]

${Object.entries(COMMANDS).map(([name, { summary, args = "" }]) => `  ${`${name} ${args}`.padEnd(22)}${summary}`).join("\n")}
`;

async function main(): Promise<number> {
  const { values, positionals: [name, path, ...args] } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean", default: false } } });
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command || path === undefined) return fail(USAGE);

  const bytes = await Bun.file(path).bytes();
  const result = loadImage(bytes);
  if (result.kind === "unsupported") return fail(`${path}: ${result.reason}`);

  const { image } = result;
  const rows = await command.run({ image, bytes, args });
  if ("problem" in rows) return fail(`${path}: ${rows.problem}`);
  if (values.json) {
    console.log(JSON.stringify({ [name!]: rows, diagnostics: image.diagnostics }, null, 2));
  } else {
    console.log(name === "info" ? toList(rows[0]!) : toText(rows));
    for (const { part, problem } of image.diagnostics) console.error(`${part}: ${problem}`);
  }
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
