import { type Coverage, findInFile, type Image, type Mapping } from "../loaders/index.ts";
import { type Address, address } from "../shared/index.ts";

const POINTER_SIZE = 8;
const MAX_OFFSET = 2 ** 32 - 1;

/** The memory of an image right after the system loads it. */
export class Memory {
  private readonly pointers: ReadonlyMap<Address, Address>;
  private readonly slots: ReadonlySet<Address>;
  private readonly importSlots: ReadonlySet<Address>;
  /** The places of `pointers` and of the addresses of imports, in order. */
  private readonly written: BigUint64Array;

  private readonly places: readonly { mapping: Mapping; first: number }[];
  private readonly tables: Coverage;

  constructor(private readonly image: Image, private readonly bytes: Uint8Array) {
    this.tables = image.coverage.filter(({ kind }) => kind === "decoded");
    let first = 0;
    this.places = image.mappings.map((mapping) => {
      const place = { mapping, first };
      first += Number(mapping.size);
      return place;
    });
    this.pointers = new Map(image.pointers.map(({ at, to }) => [at, to]));
    this.slots = new Set(image.pointers.flatMap(({ at, slot }) => (slot ? at : [])));
    this.importSlots = new Set(image.imports.flatMap(({ slots }) => slots)).difference(new Set(image.importVariables));
    this.written = BigUint64Array.from([...this.pointers.keys(), ...image.imports.flatMap(({ slots }) => slots)]).sort();
  }

  /** The system never moves the image, so its code and data can have addresses as plain numbers. */
  get fixedAddress(): boolean {
    return this.image.fixedAddress;
  }

  /**
   * Counts the bytes of all the mappings, so it is a small number even when the addresses are not, as in a
   * kernel. null: outside the image, or after the first 4 GB of it.
   */
  offsetOf(at: Address): number | null {
    const found = this.places.find(({ mapping }) => at >= mapping.address && at < mapping.address + mapping.size);
    const offset = found && found.first + Number(at - found.mapping.address);
    return offset === undefined || offset > MAX_OFFSET ? null : offset;
  }

  addressOf(offset: number): Address {
    const { mapping, first } = this.places.findLast(({ first }) => first <= offset)!;
    return address(mapping.address + BigInt(offset - first));
  }

  /** The range of memory that has an address. */
  mappingOf(at: Address): Mapping | null {
    return this.image.mappings.find(({ address, size }) => at >= address && at < address + size) ?? null;
  }

  /** The program can write there. */
  canChange(at: Address): boolean {
    return this.mappingOf(at)?.permissions.write === true && !this.slots.has(at) && !this.importSlots.has(at) && !this.image.sealed.some(({ address, size }) => at >= address && at < address + size);
  }

  /** The bytes are a table of the file format, such as the relocations, and not data of the program. */
  isFileTable(at: Address): boolean {
    const place = findInFile(this.image.mappings, at);
    return place !== null && this.tables.some(({ offset, size }) => place.offset >= offset && place.offset < offset + size);
  }

  /** The system writes an address of this image here when it loads it. */
  hasPointer(at: Address): boolean {
    return this.pointers.has(at);
  }

  /** It writes it only for the code to reach something, so the program never changes it. */
  isSlot(at: Address): boolean {
    return this.slots.has(at);
  }

  /** All the bytes that the program sees: with the zeros and the pointers that the system adds, but not the addresses of imports. */
  readLoaded(at: Address, size: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(size);
    bytes.set(this.read(at, size));
    const view = new DataView(new ArrayBuffer(POINTER_SIZE));
    for (const slot of this.writtenIn(at, size)) {
      const to = this.pointers.get(address(slot));
      if (to === undefined) continue;
      view.setBigUint64(0, to, true);
      const start = Number(slot - at);
      for (let i = Math.max(0, -start); i < POINTER_SIZE && start + i < size; i++) bytes[start + i] = view.getUint8(i);
    }
    return bytes;
  }

  /** Those of `readLoaded` that the file has. There are fewer than asked for when the file ends before. */
  readProgram(at: Address, size: number): Uint8Array {
    const inFile = this.read(at, size);
    return this.isWritten(at, inFile.length) ? this.readLoaded(at, inFile.length) : inFile;
  }

  /** There are only zeros, and the system writes nothing there. */
  isZero(at: Address, size: number): boolean {
    return !this.isWritten(at, size) && this.read(at, size).every((byte) => byte === 0);
  }

  /** The system writes an address in some of these bytes, of this image or of an import. */
  isWritten(at: Address, size: number): boolean {
    return this.writtenIn(at, size).length > 0;
  }

  /** The places that the system writes which have some byte in a range. */
  private writtenIn(at: Address, size: number): BigUint64Array {
    return this.written.subarray(countBefore(this.written, at - BigInt(POINTER_SIZE) + 1n), countBefore(this.written, at + BigInt(size)));
  }

  /** The bytes of the file for an address. There are fewer than asked for when the file ends before. */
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

function countBefore(sorted: BigUint64Array, limit: bigint): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}
