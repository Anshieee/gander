import { join } from "node:path";
import { fetchMissing } from "../fetch.ts";
import { readEntries } from "../manifest.ts";
import { type Failure, runEach } from "../runEach.ts";
import type { Found, Measure } from "./measure.ts";

const EXPECTED = join(import.meta.dir, "../engine.json");

type Result = Measure | Failure;

/** Compares the functions that gander finds in each file with engine.json. A file that got better is not an error. Gives the exit code. */
export async function measureEngine(filter: string | undefined, update: boolean): Promise<number> {
  const entries = (await readEntries()).filter(({ name }) => !filter || name.includes(filter));
  const problems = await fetchMissing(entries);
  for (const [{ name }, problem] of problems) console.log(`not measured: ${name}: ${problem}`);
  const results = new Map([...await runEach<Measure>(join(import.meta.dir, "worker.ts"), entries.filter((entry) => !problems.has(entry)))].map(([{ name }, result]) => [name, result] as const));
  const expected: Record<string, Result> = await Bun.file(EXPECTED).json().catch(() => ({}));

  const worse: string[] = [];
  let changed = 0;
  for (const [name, now] of results) {
    const before = expected[name];
    if (now.kind !== "skipped" && !Bun.deepEquals(before, now)) changed++;
    if (now.kind === "failed") worse.push(`${name}: ${now.error}`);
    else if (before) worse.push(...worseIn(before, now).map((what) => `${name}: ${what}`));
    if (now.kind !== "skipped") expected[name] = now;
  }
  if (update) await Bun.write(EXPECTED, `{\n${Object.entries(expected).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, result]) => `${JSON.stringify(name)}: ${JSON.stringify(result)}`).join(",\n")}\n}\n`);
  for (const line of worse) console.log(line);
  report([...results.values()]);
  console.log(`${results.size} files measured, ${changed} ${update ? "updated" : "with another result"}, ${worse.length} worse`);
  return worse.length > 0 && !update ? 1 : 0;
}

function worseIn(before: Result, now: Result): string[] {
  if (before.kind !== "analyzed" || now.kind !== "analyzed") return before.kind === now.kind ? [] : [`it was ${before.kind}, and now ${now.kind}`];
  const { hidden: old } = before, { hidden } = now;
  if (!old || !hidden) return [];
  return (["stripped", "withoutUnwind"] as const).flatMap((how) => [
    ...(hidden[how].found < old[how].found ? [`${how}: it found ${old[how].found} of ${old.real} functions, and now ${hidden[how].found}`] : []),
    ...(hidden[how].missed > old[how].missed ? [`${how}: it missed ${old[how].missed} bytes of code, and now ${hidden[how].missed}`] : []),
    ...(hidden[how].extra > old[how].extra ? [`${how}: ${old[how].extra} bytes were not code, and now ${hidden[how].extra}`] : []),
    ...(hidden[how].wrong > old[how].wrong ? [`${how}: ${old[how].wrong} starts were wrong, and now ${hidden[how].wrong}`] : []),
  ]);
}

function report(results: readonly Result[]): void {
  const hidden = results.flatMap((result) => (result.kind === "analyzed" && result.hidden ? [result.hidden] : []));
  const real = hidden.reduce((sum, file) => sum + file.real, 0);
  const code = hidden.reduce((sum, file) => sum + file.code, 0);
  if (code === 0) return;
  const line = (what: string, of: (file: (typeof hidden)[number]) => Found) => {
    const total = (field: keyof Found) => hidden.reduce((sum, file) => sum + of(file)[field], 0);
    if (real > 0) console.log(`${what}: ${total("found")} of ${real} functions (${((100 * total("found")) / real).toFixed(1)}%), and ${total("wrong")} wrong starts`);
    console.log(`${what}: it misses ${total("missed")} of ${code} bytes of code (${((100 * total("missed")) / code).toFixed(1)}%), and has ${total("extra")} bytes that are not code`);
  };
  line("without symbols", ({ stripped }) => stripped);
  line("also without .eh_frame", ({ withoutUnwind }) => withoutUnwind);
}
