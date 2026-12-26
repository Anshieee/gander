import { availableParallelism } from "node:os";
import { type Entry, pathOf } from "./manifest.ts";

export interface Failure { kind: "failed"; error: string }

/** Runs a script with the path of each file, and reads the JSON that it writes. Each file has a process of its own, so one that crashes gander does not stop the others. */
export async function runEach<Result>(script: string, entries: readonly Entry[], argumentsOf: (entry: Entry) => readonly string[] = () => []): Promise<Map<Entry, Result | Failure>> {
  const results = new Map<Entry, Result | Failure>();
  const left = [...entries];
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism() - 2) }, async () => {
    for (let entry = left.pop(); entry; entry = left.pop()) {
      const child = Bun.spawn(["bun", script, pathOf(entry), ...argumentsOf(entry)], { stdout: "pipe", stderr: "pipe", timeout: 180_000 });
      const [text, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      results.set(entry, child.exitCode === 0 ? JSON.parse(text) : { kind: "failed", error: error.slice(0, 500) });
    }
  }));
  return results;
}
