import type { Diagnostic } from "../../shared/index.ts";
import type { CoverageClaim } from "../coverage/coverage.ts";

interface Table { what: string; offset: bigint; count: bigint; entrySize: number }

/** The bytes of the file, and what the loader learned about them so far. */
export class ElfFile {
  private readonly view: DataView;

  constructor(readonly bytes: Uint8Array, readonly diagnostics: Diagnostic[] = [], readonly claims: CoverageClaim[] = []) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** The same file with other bytes. What the loader learns goes to both. */
  withBytes(bytes: Uint8Array): ElfFile {
    return new ElfFile(bytes, this.diagnostics, this.claims);
  }

  report(part: string, problem: string): void {
    this.diagnostics.push({ part, problem });
  }

  /** Reads the entries that are inside the file, and reports the others. */
  table<T>({ what, offset, count, entrySize }: Table, read: (view: DataView, at: number) => T): T[] {
    const size = BigInt(entrySize);
    const { size: available } = this.clip(offset, count * size);
    const inside = available / size;
    if (inside < count) this.report(what, `${count - inside} of ${count} entries are outside the file`);
    if (inside === 0n) return [];
    this.claims.push({ offset, size: inside * size, level: "decoded", what });
    return Array.from({ length: Number(inside) }, (_, i) => read(this.view, Number(offset) + i * entrySize));
  }

  /** Reads one entry, or reports it and gives null. */
  entry<T>(what: string, offset: bigint, entrySize: number, read: (view: DataView, at: number) => T): T | null {
    return this.table({ what, offset, count: 1n, entrySize }, read)[0] ?? null;
  }

  /** The number at an offset that is inside the file. */
  signed64(offset: bigint): bigint {
    return this.view.getBigInt64(Number(offset), true);
  }

  /** Reads text that ends with a zero byte. */
  strings(what: string, offset: bigint, size: bigint): StringTable {
    const range = this.clip(offset, size);
    if (range.size < size) this.report(what, `${size - range.size} of ${size} bytes are outside the file`);
    this.claims.push({ ...range, level: "decoded", what });
    return new StringTable(this.bytes.subarray(Number(range.offset), Number(range.offset + range.size)));
  }

  /** The part of a range that is inside the file. */
  clip(offset: bigint, size: bigint): { offset: bigint; size: bigint } {
    const end = BigInt(this.bytes.length);
    if (offset >= end) return { offset: end, size: 0n };
    return { offset, size: offset + size > end ? end - offset : size };
  }
}

const decoder = new TextDecoder();

export class StringTable {
  constructor(private readonly bytes: Uint8Array) {}

  /** The text at an offset. An offset outside the table gives an empty text. */
  at(offset: number): string {
    const end = this.bytes.indexOf(0, offset);
    return decoder.decode(this.bytes.subarray(offset, end === -1 ? undefined : end));
  }
}
