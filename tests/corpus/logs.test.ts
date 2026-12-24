import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import { type Frame, readCrashLog } from "../../src/loaders/index.ts";

// What versions from 2010 to 2026 of ASan, TSan, Valgrind and gdb wrote about crash.c and more.c, and the kernel about crash-mod.c.
const LOGS = join(import.meta.dir, "../fixtures/logs");
const expected: Record<string, string[]> = await Bun.file(join(LOGS, "expected.json")).json();

const show = ({ index, name, source, module }: Frame) => `${index ?? "-"} ${name ?? "?"} ${source ? `${source.file}:${source.line}` : module?.path ?? "?"}`;

test.each([...new Glob("*.txt").scanSync(LOGS)].sort())("%s", async (file) => {
  const stacks = readCrashLog(await Bun.file(join(LOGS, file)).text());
  expect(stacks.flatMap(({ title, frames }) => [title, ...frames.map(show)])).toEqual(expected[file]!);
});
