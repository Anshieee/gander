import { type Address, address } from "../../shared/index.ts";

const PAGE = 0x1000n;
/** How many pages to ask for together. */
const PAGES = 2n;

/** Something with the memory of a process, such as a debugger or a core dump. null: the process does not have all the bytes. */
export interface MemorySource { read(at: Address, size: number): Promise<Uint8Array | null> }

/** The memory of a process that does not run, read when something needs it. Code that cannot wait reads what is here, and then asks for the rest. */
export class PageMemory {
  /** null: the process does not have it. */
  private readonly pages = new Map<bigint, Uint8Array | null>();
  private readonly missing = new Set<bigint>();

  constructor(private readonly source: MemorySource) {}

  /** The bytes that are here, up to the first one that is not. */
  read(at: bigint, size: number): Uint8Array {
    const pieces: Uint8Array[] = [];
    const end = at + BigInt(size);
    for (let next = at; next < end;) {
      const start = next - (next % PAGE);
      const page = this.pages.get(start);
      if (page === undefined) for (let at = start; at < end; at += PAGE) this.missing.add(at);
      if (!page) break;
      pieces.push(page.subarray(Number(next - start), Number((end < start + PAGE ? end : start + PAGE) - start)));
      next = start + PAGE;
    }
    return Buffer.concat(pieces);
  }

  /** Gets what `read` did not find. false: it found everything. */
  async loadMissing(): Promise<boolean> {
    const wanted = new Set([...this.missing].flatMap((start) => Array.from({ length: Number(PAGES) }, (_, i) => start + BigInt(i) * PAGE)));
    this.missing.clear();
    const starts = [...wanted].filter((start) => !this.pages.has(start));
    await Promise.all(starts.map(async (start) => { this.pages.set(start, await this.source.read(address(start), Number(PAGE))); }));
    return starts.length > 0;
  }
}
