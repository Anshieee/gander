import { join, resolve } from "node:path";
import { Glob } from "bun";

const ROOT = resolve(import.meta.dir, "../..");

export interface SourceFile { path: string; text: string }

/** The files that match, with paths relative to the root of the repo. */
export async function readSourceFiles(pattern: string): Promise<SourceFile[]> {
  const paths = await Array.fromAsync(new Glob(pattern).scan(ROOT));
  return Promise.all(paths.sort().map(async (path) => ({ path, text: await Bun.file(join(ROOT, path)).text() })));
}
