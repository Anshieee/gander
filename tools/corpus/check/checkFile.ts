import { CoreDump } from "../../../src/loaders/index.ts";
import { compareWithLlvm } from "./compare.ts";
import { readFile, type Summary } from "./summary.ts";

/** What gander gives for a file of the corpus. `differences`: what LLVM says and gander does not. */
export type Result =
  | { kind: "program"; summary: Summary; differences: string[] }
  | { kind: "core"; threads: number; modules: number; signal: number | null }
  | { kind: "unsupported"; reason: string };

export async function checkFile(path: string, llvm: string): Promise<Result> {
  const bytes = await Bun.file(path).bytes();
  if (CoreDump.isCore(bytes)) {
    const core = CoreDump.read(bytes);
    if ("problem" in core) return { kind: "unsupported", reason: core.problem };
    return { kind: "core", threads: core.threads.length, modules: core.modules.length, signal: core.signal?.number ?? null };
  }
  const reading = await readFile(bytes);
  if ("reason" in reading) return reading;
  return { kind: "program", summary: reading.summary, differences: await compareWithLlvm(path, reading, llvm) };
}
