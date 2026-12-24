import { CoreDump } from "../../../src/loaders/index.ts";
import { compareWithLlvm } from "./compare.ts";
import { coreContents, fingerprintsOf, toLine } from "./contents.ts";
import { readFile, type Summary } from "./summary.ts";

/** What gander gives for a file of the corpus. `differences`: what LLVM says and gander does not. */
export type Result =
  | { kind: "program"; summary: Summary; differences: string[] }
  | { kind: "core"; threads: number; modules: number; signal: number | null; fingerprints: Record<string, string> }
  | { kind: "unsupported"; reason: string };

/** `needs`: the paths of the files with the rest of its debug information. */
export async function checkFile(path: string, llvm: string, needs: readonly string[]): Promise<Result> {
  const bytes = await Bun.file(path).bytes();
  if (CoreDump.isCore(bytes)) {
    const core = CoreDump.read(bytes);
    if ("problem" in core) return { kind: "unsupported", reason: core.problem };
    return { kind: "core", threads: core.threads.length, modules: core.modules.length, signal: core.signal?.number ?? null, fingerprints: fingerprintsOf(coreContents(core)) };
  }
  const reading = await readFile(bytes, await Promise.all(needs.map((path) => Bun.file(path).bytes())));
  if ("reason" in reading) return reading;
  return { kind: "program", summary: reading.summary, differences: await compareWithLlvm(path, reading, llvm, needs.length > 0) };
}

/** Writes everything that gander reads in a file, one thing in each line. `diff` can compare two versions of gander with it. */
export async function show(path: string): Promise<void> {
  const bytes = await Bun.file(path).bytes();
  const core = CoreDump.isCore(bytes) ? CoreDump.read(bytes) : null;
  if (core && "problem" in core) return console.log(core.problem);
  const reading = core ? { contents: coreContents(core) } : await readFile(bytes);
  if ("reason" in reading) return console.log(reading.reason);
  const output = Bun.stdout.writer();
  for (const [name, part] of Object.entries(reading.contents)) for (const item of part) output.write(`${name} ${toLine(item)}\n`);
  await output.end();
}
