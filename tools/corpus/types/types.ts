import { join } from "node:path";
import { fetchMissing } from "../fetch.ts";
import { readEntries } from "../manifest.ts";
import { type Failure, runEach } from "../runEach.ts";
import type { Deduced, Measure } from "./measure.ts";

const EXPECTED = join(import.meta.dir, "../types.json");
const WAYS = ["withoutLocals", "withoutDebug"] as const;

type Numbers = Omit<Measure, "problems">;

/** Compares the types that gander deduces in each file with types.json. A file that got better is not an error. Gives the exit code. */
export async function reportTypes(filter: string | undefined, update: boolean): Promise<number> {
  const entries = (await readEntries()).filter(({ name }) => !filter || name.includes(filter));
  const missing = await fetchMissing(entries);
  for (const [{ name }, problem] of missing) console.log(`not measured: ${name}: ${problem}`);
  const results = await runEach<Measure | null>(join(import.meta.dir, "worker.ts"), entries.filter((entry) => !missing.has(entry)));
  const expected: Record<string, Numbers> = await Bun.file(EXPECTED).json().catch(() => ({}));

  const worse: string[] = [];
  const all: Numbers[] = [];
  for (const [{ name }, result] of [...results].sort(([a], [b]) => (a.name < b.name ? -1 : 1))) {
    if (isFailure(result)) worse.push(`${name}: ${result.error}`);
    else if (result && result.pointers > 0) {
      const { problems, ...now } = result;
      if (filter) for (const problem of problems) console.log(`${name}: ${problem}`);
      if (expected[name]) worse.push(...worseIn(expected[name], now).map((what) => `${name}: ${what}`));
      all.push(expected[name] = now);
    }
  }
  if (update) await Bun.write(EXPECTED, `{\n${Object.entries(expected).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, numbers]) => `${JSON.stringify(name)}: ${JSON.stringify(numbers)}`).join(",\n")}\n}\n`);
  for (const line of worse) console.log(line);
  const pointers = all.reduce((sum, file) => sum + file.pointers, 0);
  for (const way of WAYS) {
    const total = (field: keyof Deduced) => all.reduce((sum, file) => sum + file[way][field], 0);
    console.log(`${way}: ${total("typed")} of ${pointers} pointers have a type. ${total("firstPart")} have the one of the first part, and ${total("wrong")} have another one`);
  }
  console.log(`${all.length} files measured, ${worse.length} worse`);
  return worse.length > 0 && !update ? 1 : 0;
}

const isFailure = (result: Measure | Failure | null): result is Failure => result !== null && "kind" in result;

const right = ({ typed, wrong }: Deduced) => typed - wrong;

const worseIn = (before: Numbers, now: Numbers) => WAYS.flatMap((way) => [
  ...(right(now[way]) < right(before[way]) ? [`${way}: ${right(before[way])} types were right, and now ${right(now[way])}`] : []),
  ...(now[way].wrong > before[way].wrong ? [`${way}: ${before[way].wrong} types were wrong, and now ${now[way].wrong}`] : []),
]);
