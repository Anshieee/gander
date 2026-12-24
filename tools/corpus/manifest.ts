import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Glob } from "bun";

/** One file of the corpus. */
export type Entry = Downloaded | Made;

/** The repo only has where it comes from and its hash, because most licenses do not let us copy it. */
export interface Downloaded {
  kind: "downloaded";
  name: string;
  sha256: string;
  /** The file, or the package that has it. */
  url: string;
  /** Where the file is in the package. */
  member?: string;
  /** What this file has that the others did not have when we chose it. */
  why: string[];
}

/** A file that we built, for what no package has. It is in the repo. */
export interface Made { kind: "made"; name: string; path: string }

const HERE = import.meta.dir;
const MADE = resolve(HERE, "../../tests/fixtures/corpus");
const CACHE = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "gander/corpus");

export const EXPECTED = join(HERE, "expected.json");

export async function readEntries(): Promise<Entry[]> {
  const downloaded: Omit<Downloaded, "kind">[] = await Bun.file(join(HERE, "manifest.json")).json();
  return [...readMade(), ...downloaded.map((entry) => ({ kind: "downloaded" as const, ...entry }))];
}

export function readMade(): Made[] {
  return [...new Glob("*.so").scanSync(MADE)].sort().map((file) => ({ kind: "made", name: `made/${file}`, path: join(MADE, file) }));
}

export const pathOf = (entry: Entry) => (entry.kind === "made" ? entry.path : join(CACHE, entry.sha256));
