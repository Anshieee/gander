import { findInFile, type Image, type Mapping } from "../loaders/index.ts";
import { type Address, address } from "../shared/index.ts";

/** The memory of an image right after the system loads it. */
export class Memory {
  private readonly pointers: ReadonlyMap<Address, Address>;

  constructor(private readonly image: Image, private readonly bytes: Uint8Array) {
    this.pointers = new Map(image.pointers.map(({ at, to }) => [at, to]));
  }

  /** The range of memory that has an address. */
  mappingOf(at: Address): Mapping | null {
    return this.image.mappings.find(({ address, size }) => at >= address && at < address + size) ?? null;
  }

  /** The system writes an address of this image here when it loads it. */
  hasPointer(at: Address): boolean {
    return this.pointers.has(at);
  }

  /** The bytes at an address. There are fewer than asked for when the file ends before. */
  read(at: Address, size: number): Uint8Array {
    const place = findInFile(this.image.mappings, at);
    if (!place) return new Uint8Array();
    const start = Number(place.offset);
    return this.bytes.subarray(start, start + Math.min(size, Number(place.available)));
  }

  /** The address that is stored at an address. */
  readPointer(at: Address): Address | null {
    const written = this.pointers.get(at);
    if (written !== undefined) return written;
    const bytes = this.read(at, 8);
    return bytes.length < 8 ? null : address(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true));
  }

  readInt32(at: Address): number | null {
    const bytes = this.read(at, 4);
    return bytes.length < 4 ? null : new DataView(bytes.buffer, bytes.byteOffset).getInt32(0, true);
  }
}
