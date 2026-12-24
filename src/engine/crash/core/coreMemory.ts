import type { CoreDump } from "../../../loaders/index.ts";
import type { Address } from "../../../shared/index.ts";
import type { MemorySource } from "../../run/pageMemory.ts";
import type { ModuleFiles } from "./moduleFiles.ts";

const PAGE = 0x1000n;

/** The memory of a process that crashed. Linux leaves out of the dump what is the same in a file, such as the code, so it comes from the files. */
export class CoreMemory implements MemorySource {
  /** `files`: those that gander has now. */
  constructor(private readonly core: CoreDump, private readonly files: () => ModuleFiles) {}

  async read(at: Address, size: number): Promise<Uint8Array | null> {
    const pieces: Uint8Array[] = [];
    const end = at + BigInt(size);
    for (let next: bigint = at; next < end;) {
      const start = next - (next % PAGE);
      const page = this.page(start);
      if (!page) return null;
      pieces.push(page.subarray(Number(next - start), Number((end < start + PAGE ? end : start + PAGE) - start)));
      next = start + PAGE;
    }
    return Buffer.concat(pieces);
  }

  private page(start: bigint): Uint8Array | null {
    const bytes = this.core.read(start, Number(PAGE));
    if (bytes.length === Number(PAGE)) return bytes; // a dump that was cut can have less
    const region = this.core.regions.find((region) => start >= region.start && start < region.end);
    const module = region?.file && this.core.moduleAt(start);
    const file = module && this.files().of(module);
    return file ? file.page(region!.file!.offset + start - region!.start, Number(PAGE)) : null;
  }
}
