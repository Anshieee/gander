import { type Target, unescape } from "../../debugger/index.ts";
import { type CoreModule, readLinkedNames, readLoadedFile } from "../../loaders/index.ts";
import { address } from "../../shared/index.ts";
import { PageMemory } from "../run/pageMemory.ts";

const PAGE = 0x1000;
const LIBRARY = /<library name="([^"]*)"[^>]*\sl_addr="0x([0-9a-f]+)"/g;

/** The files that are in the memory of a process. */
export class ProcessModules {
  /** The first one is the program. */
  list: readonly CoreModule[];
  /** Those that were there at some moment, by their name and place. */
  private readonly known = new Map<string, Promise<CoreModule | null>>();

  constructor(private readonly target: Target, program: CoreModule) {
    this.list = [program];
  }

  /** The program can open and close libraries while it runs. */
  async refresh(): Promise<void> {
    const libraries = await Promise.all((await this.find()).map(({ path, start }) => {
      const key = `${path} ${start}`;
      if (!this.known.has(key)) this.known.set(key, this.read(path, start));
      return this.known.get(key)!;
    }));
    this.list = [this.list[0]!, ...libraries.filter((module) => module !== null)];
  }

  at(pc: bigint): CoreModule | null {
    return this.list.find(({ start, end }) => pc >= start && pc < end) ?? null;
  }

  /** Some targets read the list of the loader themselves, which takes one trip through the network. */
  private async find(): Promise<{ path: string; start: bigint }[]> {
    const text = Buffer.from(await this.target.about("libraries-svr4")).toString();
    if (text !== "") return [...text.matchAll(LIBRARY)].map(([, name, start]) => ({ path: unescape(name!), start: BigInt(`0x${start}`) }));
    const memory = new PageMemory(this.target);
    for (;;) {
      const libraries = readLinkedNames(this.list[0]!.start, memory);
      if (!(await memory.loadMissing())) return libraries.map(({ path, added }) => ({ path, start: added }));
    }
  }

  private async read(path: string, start: bigint): Promise<CoreModule | null> {
    const page = await this.target.read(address(start), PAGE);
    const file = page && readLoadedFile(page);
    return file && { path, start, end: start + file.size, buildId: file.buildId };
  }
}
