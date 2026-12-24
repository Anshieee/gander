import { join } from "node:path";
import { fetchMissing } from "../fetch.ts";
import { readEntries } from "../manifest.ts";
import { type Failure, runEach } from "../runEach.ts";
import type { SpreadMeasure } from "./measure.ts";

const EXPECTED = join(import.meta.dir, "../spread.json");

type Numbers = Omit<SpreadMeasure, "problems">;

/** Compares how far declared types go in each file with spread.json. A file that got better is not an error. Gives the exit code. */
export async function reportSpread(filter: string | undefined, update: boolean): Promise<number> {
  const entries = (await readEntries()).filter(({ name }) => !filter || name.includes(filter));
  const missing = await fetchMissing(entries);
  for (const [{ name }, problem] of missing) console.log(`not measured: ${name}: ${problem}`);
  const results = await runEach<SpreadMeasure | null>(join(import.meta.dir, "worker.ts"), entries.filter((entry) => !missing.has(entry)));
  const expected: Record<string, Numbers> = await Bun.file(EXPECTED).json().catch(() => ({}));

  const worse: string[] = [];
  const all: Numbers[] = [];
  for (const [{ name }, result] of [...results].sort(([a], [b]) => (a.name < b.name ? -1 : 1))) {
    if (isFailure(result)) worse.push(`${name}: ${result.error}`);
    else if (result && result.declared > 0) {
      const { problems, ...now } = result;
      if (filter) for (const problem of problems) console.log(`${name}: ${problem}`);
      const before = expected[name];
      if (before && now.right < before.right) worse.push(`${name}: ${before.right} types were right, and now ${now.right}`);
      if (before && now.wrong > before.wrong) worse.push(`${name}: ${before.wrong} types were wrong, and now ${now.wrong}`);
      all.push(expected[name] = now);
    }
  }
  if (update) await Bun.write(EXPECTED, `{\n${Object.entries(expected).map(([name, numbers]) => `${JSON.stringify(name)}: ${JSON.stringify(numbers)}`).join(",\n")}\n}\n`);
  for (const line of worse) console.log(line);
  const total = (field: keyof Numbers) => all.reduce((sum, file) => sum + file[field], 0);
  console.log(`${total("declared")} declarations gave ${total("right")} of ${total("pointers")} pointers their type. ${total("firstMember")} have the one of the first member or the other way around, and ${total("wrong")} have another one`);
  console.log(`${all.length} files measured, ${worse.length} worse`);
  return worse.length > 0 && !update ? 1 : 0;
}

const isFailure = (result: SpreadMeasure | Failure | null): result is Failure => result !== null && "kind" in result;
