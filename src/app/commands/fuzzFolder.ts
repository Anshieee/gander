import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { FoundPlace } from "../../engine/index.ts";
import type { Problem } from "./command.ts";

const MAX_NAME = 80;

/** The inputs of one function, in the current folder. What a run finds stays for the next one. */
export class FuzzFolder {
  readonly inputs: string;
  private readonly crashes: string;

  constructor(name: string) {
    const folder = `fuzz-${fileName(name)}`;
    this.inputs = join(folder, "inputs");
    this.crashes = join(folder, "crashes");
  }

  /** What the runs before found. The inputs that stopped the function are there too, so a run says if they still do. */
  async read(): Promise<Uint8Array[]> {
    const found = await Promise.all([this.inputs, this.crashes].map((folder) => readFolder(folder).catch(() => [])));
    return found.flat();
  }

  async addInput(input: Uint8Array): Promise<void> {
    await Bun.write(join(this.inputs, `${hashOf(input)}.bin`), input);
  }

  /** The name says the place, so the same place has one file after many runs. */
  async addCrash({ where, how, shortest }: FoundPlace): Promise<{ path: string; size: number }> {
    const path = join(this.crashes, `${fileName(`${where ?? "outside"}-${how}`)}.bin`);
    await Bun.write(path, shortest);
    return { path, size: shortest.length };
  }
}

/** Reads files, and all the files of folders. */
export async function readSeeds(paths: readonly string[]): Promise<Uint8Array[] | Problem> {
  const seeds: Uint8Array[] = [];
  for (const path of paths) {
    try {
      seeds.push(...((await stat(path)).isDirectory() ? await readFolder(path) : [await Bun.file(path).bytes()]));
    } catch {
      return { problem: `gander cannot read ${path}` };
    }
  }
  return seeds;
}

async function readFolder(folder: string): Promise<Uint8Array[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return Promise.all(entries.filter((entry) => entry.isFile()).sort((a, b) => (a.name < b.name ? -1 : 1)).map(({ name }) => Bun.file(join(folder, name)).bytes()));
}

const hashOf = (bytes: Uint8Array | string) => Bun.hash(bytes).toString(16).padStart(16, "0");

/** A name of C++ can have any letter, and be longer than a file can. */
function fileName(text: string): string {
  const name = text.replace(/[^\w.+-]+/g, "_");
  return name === text && name.length <= MAX_NAME ? name : `${name.slice(0, MAX_NAME)}-${hashOf(text).slice(0, 8)}`;
}
