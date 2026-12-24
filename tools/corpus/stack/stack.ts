import { join } from "node:path";
import { fetchMissing } from "../fetch.ts";
import { readEntries } from "../manifest.ts";
import { type Failure, runEach } from "../runEach.ts";
import type { StackMeasure } from "./measure.ts";

const EXPECTED = join(import.meta.dir, "../stack.json");
/** How many causes to show. */
const MAX_CAUSES = 15;

type Numbers = Omit<StackMeasure, "problems" | "causes">;

/** Compares where gander says that the stack is with `.eh_frame`, and with stack.json. A file that got better is not an error. Gives the exit code. */
export async function reportStack(filter: string | undefined, update: boolean): Promise<number> {
  const entries = (await readEntries()).filter(({ name }) => !filter || name.includes(filter));
  const missing = await fetchMissing(entries);
  for (const [{ name }, problem] of missing) console.log(`not measured: ${name}: ${problem}`);
  const results = await runEach<StackMeasure | null>(join(import.meta.dir, "worker.ts"), entries.filter((entry) => !missing.has(entry)));
  const expected: Record<string, Numbers> = await Bun.file(EXPECTED).json().catch(() => ({}));

  const worse: string[] = [];
  const all: Numbers[] = [];
  const causes = new Map<string, number>();
  for (const [{ name }, result] of [...results].sort(([a], [b]) => (a.name < b.name ? -1 : 1))) {
    if (isFailure(result)) worse.push(`${name}: ${result.error}`);
    else if (result && result.functions > 0) {
      const { problems, causes: found, ...now } = result;
      if (filter) for (const problem of problems) console.log(`${name}: ${problem}`);
      for (const [cause, count] of Object.entries(found)) causes.set(cause, (causes.get(cause) ?? 0) + count);
      const before = expected[name];
      if (before && now.right < before.right) worse.push(`${name}: ${before.right} places were right, and now ${now.right}`);
      if (before && now.wrong > before.wrong) worse.push(`${name}: ${before.wrong} places were wrong, and now ${now.wrong}`);
      if (now.unsettled > 0) worse.push(`${name}: the values of ${now.unsettled} functions never settle`);
      all.push(expected[name] = now);
    }
  }
  if (update) await Bun.write(EXPECTED, `{\n${Object.entries(expected).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, numbers]) => `${JSON.stringify(name)}: ${JSON.stringify(numbers)}`).join(",\n")}\n}\n`);
  for (const line of worse) console.log(line);
  const total = (of: (file: Numbers) => number) => all.reduce((sum, file) => sum + of(file), 0);
  console.log(`rsp: ${total(({ right }) => right)} right, ${total(({ wrong }) => wrong)} wrong and ${total(({ unknown }) => unknown)} not known`);
  console.log(`${total(({ incomplete }) => incomplete)} more are different in functions with incomplete rules`);
  console.log(`rbp: ${total(({ frame }) => frame.right)} right, ${total(({ frame }) => frame.wrong)} wrong and ${total(({ frame }) => frame.unknown)} not known`);
  console.log("why rsp is not known, with the number of instructions:");
  for (const [cause, count] of [...causes].sort(([, a], [, b]) => b - a).slice(0, MAX_CAUSES)) console.log(`${String(count).padStart(8)}  ${cause}`);
  console.log(`${all.length} files measured, ${worse.length} worse`);
  return worse.length > 0 && !update ? 1 : 0;
}

const isFailure = (result: StackMeasure | Failure | null): result is Failure => result !== null && "kind" in result;
