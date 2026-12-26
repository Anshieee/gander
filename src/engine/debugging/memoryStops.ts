import type { HeapUse } from "../../debugger/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { ProcessPlaces } from "../run/processPlaces.ts";
import { findHeapCode } from "./heapCode.ts";
import type { Process } from "./process.ts";
import type { WatchQuestion } from "./watches.ts";

/** The writes and reads that the user wants to stop at, also after the process starts its program again. */
export class MemoryStops {
  private readonly watched: WatchQuestion[] = [];
  private heapUses: ReadonlySet<HeapUse> = new Set();

  /** `getLibrary`: gets a file that is not on this computer. */
  constructor(private readonly open: OpenImage, private readonly path: string, private readonly process: Process, private readonly places: ProcessPlaces, private readonly getLibrary: (name: string) => Promise<unknown>) {}

  /** Those of a process that made this one with `fork`, which has them already. */
  take({ watched, heapUses }: MemoryStops): void {
    this.watched.push(...watched);
    this.heapUses = heapUses;
  }

  /** false: the server cannot, or the process does not have the memory. */
  async add(wanted: WatchQuestion): Promise<boolean> {
    const { name, at, size } = wanted;
    const found = typeof at === "bigint" ? at : this.places.toProcess(at);
    this.watched.push(wanted);
    return found !== null && this.process.watches.add({ name, at: found, size });
  }

  /** These uses of memory outside of the blocks that `malloc` gave. */
  async addHeap(uses: ReadonlySet<HeapUse>): Promise<true | { problem: string }> {
    this.heapUses = uses;
    const heap = await findHeapCode(this.open, this.path, this.process.modules.list.slice(1), this.places, this.getLibrary);
    if (heap === null) return { problem: "gander does not find malloc in the program or in its libraries, so it does not know which memory is of a block" };
    return (await this.process.watches.addHeap(heap, uses)) || { problem: `only the QEMU of gander knows the blocks of malloc, so ${[...uses].map((use) => `bad-${use}`).join(" and ")} does not go with --debug` };
  }

  /** The process has the open file again, after `exec`. */
  async putAgain(): Promise<void> {
    for (const wanted of this.watched.splice(0)) await this.add(wanted);
    if (this.heapUses.size > 0) await this.addHeap(this.heapUses);
  }
}
