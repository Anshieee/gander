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
  /** The names of the files with the rest of its debug information. */
  needs?: string[];
}

/** A file that we built, for what no package has. It is in the repo. */
export interface Made { kind: "made"; name: string; path: string; needs?: string[] }

const HERE = import.meta.dir;
const MADE = resolve(HERE, "../../tests/fixtures/corpus");
const CACHE = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "gander/corpus");

export const EXPECTED = join(HERE, "expected.json");

export async function readEntries(): Promise<Entry[]> {
  const downloaded: Omit<Downloaded, "kind">[] = await Bun.file(join(HERE, "manifest.json")).json();
  return [...readMade(), ...downloaded.map((entry) => ({ kind: "downloaded" as const, ...entry }))];
}

/** A program goes before the .dwo and .dwp files that start with its name. */
export function readMade(): Made[] {
  const files = [...new Glob("*.{so,o,dwo,dwp}").scanSync(MADE)].sort();
  return files.map((file) => {
    const needs = file.endsWith(".so") ? files.filter((other) => /dw[op]$/.test(other) && other.startsWith(file.replace("so", ""))).map((other) => `made/${other}`) : [];
    return { kind: "made", name: `made/${file}`, path: join(MADE, file), ...(needs.length > 0 && { needs }) };
  });
}

export const pathOf = (entry: Entry) => (entry.kind === "made" ? entry.path : join(CACHE, entry.sha256));
