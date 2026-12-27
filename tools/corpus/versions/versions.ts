import { join } from "node:path";
import { fetchMissing } from "../fetch.ts";
import { type Downloaded, pathOf } from "../manifest.ts";
import { runEach } from "../runEach.ts";
import type { VersionsMeasure } from "./measure.ts";

const EXPECTED = join(import.meta.dir, "../versions.json");

type Source = Pick<Downloaded, "url" | "member" | "sha256">;
/** `names`: the file with the names of the functions. Without it, only those that the program exports count. */
type Version = Source & { names?: Source };
/** `fixed`: the functions that the update fixed. */
interface Pair { name: string; old: Version; new: Version; fixed?: string[] }

type Numbers = Omit<VersionsMeasure, "problems">;

/** Compares the pairs that gander makes with the names of the functions, and with versions.json. A pair that got better is not an error. Gives the exit code. */
export async function reportVersions(filter: string | undefined, update: boolean): Promise<number> {
  const pairs: Pair[] = (await Bun.file(join(import.meta.dir, "pairs.json")).json()).filter(({ name }: Pair) => !filter || name.includes(filter));
  const files = new Map(pairs.map((pair) => [entryOf(pair.name, pair.old), [pair.old.names ?? pair.old, pair.new, pair.new.names ?? pair.new].map((source) => entryOf(pair.name, source))] as const));
  const fixed = new Map(pairs.map((pair) => [pair.name, pair.fixed ?? []]));
  const missing = await fetchMissing([...new Map([...files].flat(2).map((entry) => [entry.sha256, entry])).values()]);
  const lost = new Map([...missing].map(([entry, problem]) => [pathOf(entry), problem]));
  const problemOf = (old: Downloaded) => [old, ...files.get(old)!].map((entry) => lost.get(pathOf(entry))).find((problem) => problem !== undefined);
  for (const old of files.keys()) if (problemOf(old)) console.log(`not measured: ${old.name}: ${problemOf(old)}`);
  const results = await runEach<VersionsMeasure>(join(import.meta.dir, "worker.ts"), [...files.keys()].filter((old) => !problemOf(old)), (old) => [...files.get(old as Downloaded)!.map(pathOf), ...fixed.get(old.name)!]);
  const expected: Record<string, Numbers> = await Bun.file(EXPECTED).json().catch(() => ({}));

  const worse: string[] = [];
  const all: Numbers[] = [];
  for (const [{ name }, result] of [...results].sort(([a], [b]) => (a.name < b.name ? -1 : 1))) {
    if ("kind" in result) {
      worse.push(`${name}: ${result.error}`);
      continue;
    }
    const { problems, ...now } = result;
    if (filter) for (const problem of problems) console.log(`${name}: ${problem}`);
    if (expected[name]) worse.push(...worseIn(expected[name], now).map((what) => `${name}: ${what}`));
    all.push(expected[name] = now);
  }
  if (update) await Bun.write(EXPECTED, `{\n${Object.entries(expected).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, numbers]) => `${JSON.stringify(name)}: ${JSON.stringify(numbers)}`).join(",\n")}\n}\n`);
  for (const line of worse) console.log(line);
  const total = (of: (pair: Numbers) => number) => all.reduce((sum, pair) => sum + of(pair), 0);
  console.log(`sure: ${total(({ sure }) => sure.right)} right and ${total(({ sure }) => sure.wrong)} wrong`);
  console.log(`probable: ${total(({ probable }) => probable.right)} right and ${total(({ probable }) => probable.wrong)} wrong`);
  console.log(`${total(({ missed }) => missed)} functions are in both and have no pair`);
  const places = all.flatMap(({ fixed }) => Object.values(fixed));
  console.log(`${places.filter((place) => place !== null).length} of ${places.length} fixed functions are in the list, and ${places.filter((place) => place !== null && place <= 20).length} in the first 20 rows`);
  console.log(`${all.length} pairs measured, ${worse.length} worse`);
  return worse.length > 0 && !update ? 1 : 0;
}

const entryOf = (name: string, { url, member, sha256 }: Source): Downloaded => ({ kind: "downloaded", name, url, sha256, why: [], ...(member !== undefined && { member }) });

function worseIn(before: Numbers, now: Numbers): string[] {
  const rightIn = ({ sure, probable }: Numbers) => sure.right + probable.right;
  return [
    ...(rightIn(now) < rightIn(before) ? [`${rightIn(before)} pairs were right, and now ${rightIn(now)}`] : []),
    ...(["sure", "probable"] as const).flatMap((kind) => (now[kind].wrong > before[kind].wrong ? [`${before[kind].wrong} ${kind} pairs were wrong, and now ${now[kind].wrong}`] : [])),
    ...Object.entries(before.fixed).flatMap(([name, place]) => {
      const after = now.fixed[name] ?? null;
      return place !== null && (after === null || after > place) ? [`${name} was in row ${place}, and now ${after === null ? "it is not in the list" : `in ${after}`}`] : [];
    }),
  ];
}
