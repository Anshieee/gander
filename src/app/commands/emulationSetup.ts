import { type EmulationOptions, type OpenImage, parseResult, parseSetting } from "../../engine/index.ts";
import type { Problem, RunOptions } from "./command.ts";

/** What the options say about a function that runs in the emulator. */
export async function readSetup(opened: OpenImage, { input, results, settings }: RunOptions): Promise<EmulationOptions | Problem> {
  const given = readAll(results, (text) => parseResult(opened, text));
  if ("problem" in given) return given;
  const set = readAll(settings, (text) => parseSetting(opened, text));
  if ("problem" in set) return set;
  return { results: new Map(given.map(({ name, value }) => [name, value])), settings: set, input: input === null ? null : await Bun.file(input).bytes() };
}

/** Reads all of them, or gives the first problem. */
export function readAll<T extends object>(texts: readonly string[], read: (text: string) => T | Problem): T[] | Problem {
  const all: T[] = [];
  for (const text of texts) {
    const one = read(text);
    if ("problem" in one) return one;
    all.push(one);
  }
  return all;
}
