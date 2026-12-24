import { type Address, address } from "../../shared/index.ts";
import type { Connection } from "./connection.ts";
import { dataOf, openFile } from "./files.ts";

/** A part of the memory with the same permissions. `end`: the first address after it. */
export interface Region { start: Address; end: Address; isCode: boolean; /** A file, or a name of the system such as "[heap]". "": it has none. */ name: string }

const PART_SIZE = 0x1000;
/** Linux ends each answer at the end of a line, so the next question starts a little before the end of this one. */
const STEP = PART_SIZE - 0x200;
/** How many parts to ask for together, because each trip can take long. */
const PARTS = 4;
const LINE = /^([0-9a-f]+)-([0-9a-f]+) ..(.). \S+ \S+ \S+ *(.*)$/gm;

/** The memory of a process of Linux, from the list that the system has. */
export class ProcessRegions {
  /** The list, which says what is there each time that something reads it. */
  private file: Promise<string | null> | null = null;

  constructor(private readonly connection: Connection, private readonly process: number) {}

  /** null: the target cannot read files. */
  async read(): Promise<Region[] | null> {
    const file = await (this.file ??= openFile(this.connection, `/proc/${this.process}/maps`));
    if (file === null) return null;
    let text = "";
    for (;;) {
      const starts = Array.from({ length: PARTS }, (_, i) => text.length + i * STEP);
      const parts = await Promise.all(starts.map((at) => this.connection.ask(`vFile:pread:${file},${PART_SIZE.toString(16)},${at.toString(16)}`)));
      const before = text.length;
      for (const [i, part] of parts.entries()) {
        const from = text.length - starts[i]!;
        if (from >= 0) text += dataOf(part)?.toString("latin1").slice(from) ?? "";
      }
      if (text.length === before) break;
    }
    return [...text.matchAll(LINE)].map(([, start, end, execute, name]) => ({
      start: address(BigInt(`0x${start}`)), end: address(BigInt(`0x${end}`)), isCode: execute === "x", name: Buffer.from(name!, "latin1").toString(),
    }));
  }
}
