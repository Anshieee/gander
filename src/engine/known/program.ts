import type { Image } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Memory } from "../memory.ts";
import type { Link } from "./library.ts";

interface Region { start: number; end: number; bytes: Uint8Array; view: DataView }

const LEA = 0x8d, MOVE = 0x8b, MOVE_NUMBER = 0xc7, CALL = 0xe8, JUMP = 0xe9, CALL_OR_JUMP = 0xff, CALL_FROM = 0x15, JUMP_FROM = 0x25;
/** The bits of the second byte of an instruction that say "the distance from the next one". */
const FROM_NEXT = 0x05;
/** `mov`, `test` and the others with a number, which is the address. */
const WITH_NUMBER = [MOVE_NUMBER, 0xf7, 0x81];

/** Reads the bytes of a program where the functions of libraries can be. A place counts from its first address, so it is a number that is fast to use. */
export class Program {
  private readonly first: bigint;
  private readonly regions: Region[];
  private readonly mapped: { start: number; end: number }[];
  private last: Region | undefined;

  constructor({ mappings }: Pick<Image, "mappings">, private readonly memory: Memory) {
    this.first = mappings.reduce((least, { address }) => (address < least ? address : least), mappings[0]?.address ?? 0n);
    this.mapped = mappings.map(({ address, size }) => ({ start: this.placeOf(address), end: this.placeOf(address) + Number(size) }));
    this.regions = mappings.flatMap(({ address, source }) => {
      if (!source) return [];
      const bytes = memory.read(address, Number(source.size));
      const start = this.placeOf(address);
      return [{ start, end: start + bytes.length, bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.length) }];
    });
  }

  placeOf(at: Address): number {
    return Number(at - this.first);
  }

  addressOf(place: number): Address {
    return address(this.first + BigInt(place));
  }

  /** The bytes that have a place, and where it is in them. null: the file has none there. */
  at(place: number): { bytes: Uint8Array; view: DataView; offset: number } | null {
    if (!this.last || place < this.last.start || place >= this.last.end) this.last = this.regions.find(({ start, end }) => place >= start && place < end);
    return this.last ? { bytes: this.last.bytes, view: this.last.view, offset: place - this.last.start } : null;
  }

  /** Also when it is only zeros. */
  isInMemory(place: number): boolean {
    return this.mapped.some(({ start, end }) => place >= start && place < end);
  }

  /** The instructions that read a table are one of the few that a linker writes there. `false`: the function at a place is another one. */
  canHave(start: number, links: readonly Link[]): boolean {
    const { bytes, offset } = this.at(start)!;
    return links.every(({ kind, at }) => {
      if (kind !== "table") return true;
      const [operation, mode] = [bytes[offset + at - 2]!, bytes[offset + at - 1]!];
      return (mode & 0xc7) === FROM_NEXT || mode === CALL || operation === JUMP || (WITH_NUMBER.includes(operation) && mode >= 0xc0);
    });
  }

  /** Where a link of a part that is at a place goes. null: the bytes do not say it. */
  follow(start: number, { kind, at, distance }: Link): number | null {
    const found = this.at(start);
    if (!found || kind === "other") return null;
    const { bytes, view, offset } = found;
    const from = offset + at;
    if (from < 2 || from + 4 > bytes.length) return null;
    const number = (more = 0) => view.getInt32(from + more, true);
    switch (kind) {
      case "relative": return start + at + number() + distance;
      case "address": return Number(BigInt(number() + distance) - this.first);
      case "pointer": return this.pointerAt(start + at, distance);
      case "table": {
        const [operation, mode] = [bytes[from - 2], bytes[from - 1]];
        // The linker writes `jmp far; nop` for a jump of 6 bytes, and `addr32 call far` for a call.
        if (operation === JUMP) return start + at + 3 + number(-1);
        const next = start + at + 4 + number();
        if (operation === LEA || mode === CALL || mode === JUMP) return next;
        if (operation === MOVE_NUMBER) return Number(BigInt(number()) - this.first);
        return operation === MOVE || (operation === CALL_OR_JUMP && (mode === CALL_FROM || mode === JUMP_FROM)) ? this.pointerAt(next, 0) : null;
      }
    }
  }

  private pointerAt(place: number, distance: number): number | null {
    const to = place < 0 ? null : this.memory.readPointer(this.addressOf(place));
    return to === null || to === 0n ? null : Number(to - this.first) + distance;
  }
}
