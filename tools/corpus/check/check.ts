import { availableParallelism } from "node:os";
import { fetchMissing } from "../fetch.ts";
import { type Entry, EXPECTED, pathOf, readEntries } from "../manifest.ts";
import type { Result } from "./checkFile.ts";

const LLVM = process.env.LLVM_BIN ?? "/opt/homebrew/opt/llvm/bin";

/** Compares what gander reads in each file with expected.json. With `update` it writes that file. Gives the exit code. */
export async function check(filter: string | undefined, update: boolean): Promise<number> {
  const all = await readEntries();
  const entries = all.filter(({ name }) => !filter || name.includes(filter) || all.some((other) => other.name.includes(filter) && other.needs?.includes(name)));
  const problems = await fetchMissing(entries);
  for (const [{ name }, problem] of problems) console.log(`not checked: ${name}: ${problem}`);
  const results = await runAll(entries.filter((entry) => !problems.has(entry)));

  const expected: Record<string, unknown> = await Bun.file(EXPECTED).json().catch(() => ({}));
  let changed = 0;
  for (const [{ name }, result] of results) {
    if (Bun.deepEquals(result, expected[name])) continue;
    changed++;
    if (!update) console.log(`${name}\n${changesOf(expected[name], result).map((change) => `  ${change}`).join("\n")}`);
    else expected[name] = result;
  }
  if (update) await Bun.write(EXPECTED, `${JSON.stringify(Object.fromEntries(Object.entries(expected).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
  console.log(`${results.size} files checked, ${changed} ${update ? "updated" : "with another result"}, ${problems.size} not checked`);
  return changed > 0 && !update ? 1 : 0;
}

/** Such as `summary.relocations: 5, and now 4`. */
function changesOf(before: unknown, now: unknown, path: readonly string[] = []): string[] {
  if (Bun.deepEquals(before, now)) return [];
  const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isRecord(before) || !isRecord(now)) return [`${path.join(".")}: ${JSON.stringify(before)}, and now ${JSON.stringify(now)}`];
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].flatMap((key) => changesOf(before[key], now[key], [...path, key]));
}

/** Each file has a process of its own, so one that crashes gander does not stop the others. */
async function runAll(entries: readonly Entry[]): Promise<Map<Entry, Result | { kind: "failed"; error: string }>> {
  const results = new Map<Entry, Result | { kind: "failed"; error: string }>();
  const left = [...entries];
  const places = new Map(entries.map((entry) => [entry.name, pathOf(entry)]));
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism() - 2) }, async () => {
    for (let entry = left.pop(); entry; entry = left.pop()) {
      const child = Bun.spawn(["bun", `${import.meta.dir}/worker.ts`, pathOf(entry), LLVM, ...(entry.needs ?? []).flatMap((name) => places.get(name) ?? [])], { stdout: "pipe", stderr: "pipe", timeout: 60_000 });
      const [text, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      results.set(entry, child.exitCode === 0 ? JSON.parse(text) : { kind: "failed", error: error.slice(0, 500) });
    }
  }));
  return results;
}
