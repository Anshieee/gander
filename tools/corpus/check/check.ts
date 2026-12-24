import { fetchMissing } from "../fetch.ts";
import { EXPECTED, pathOf, readEntries } from "../manifest.ts";
import { runEach } from "../runEach.ts";
import type { Result } from "./checkFile.ts";

const LLVM = process.env.LLVM_BIN ?? "/opt/homebrew/opt/llvm/bin";

/** Compares what gander reads in each file with expected.json. With `update` it writes that file. Gives the exit code. */
export async function check(filter: string | undefined, update: boolean): Promise<number> {
  const all = await readEntries();
  const entries = all.filter(({ name }) => !filter || name.includes(filter) || all.some((other) => other.name.includes(filter) && other.needs?.includes(name)));
  const problems = await fetchMissing(entries);
  for (const [{ name }, problem] of problems) console.log(`not checked: ${name}: ${problem}`);
  const places = new Map(entries.map((entry) => [entry.name, pathOf(entry)]));
  const results = await runEach<Result>(`${import.meta.dir}/worker.ts`, entries.filter((entry) => !problems.has(entry)),
    ({ needs = [] }) => [LLVM, ...needs.flatMap((name) => places.get(name) ?? [])]);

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
