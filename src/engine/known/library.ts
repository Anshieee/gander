/** How to work out where a link goes from what the linker wrote. */
export type LinkKind =
  /** The distance from the place of the link. */
  | "relative"
  /** The address, in 4 bytes. */
  | "address"
  /** The address, in 8 bytes. */
  | "pointer"
  /** The instruction reads the address from a table. The linker often changes the instruction, so that it has the address or the distance. */
  | "table"
  /** Something that is not an address, such as the place of a variable of a thread. */
  | "other";

/** A place in a part whose bytes the linker writes. */
export interface Link {
  at: number;
  kind: LinkKind;
  /** The bytes that the linker can change, from `at`. */
  from: number;
  to: number;
  /** The place that it goes to is the one that the bytes say plus this. */
  distance: number;
  /** The number of a part, or after them the one of a name in `outside`. null: it goes to something without a name. An "other" link has one too, but the bytes do not say where that is. */
  target: number | null;
}

/** A function or a variable of a library. It has no code: only what is necessary to recognize it. */
export interface Part {
  kind: "code" | "data";
  /** The first one is the one to show. Empty: only the compiler named it, and it is here for the parts around it. */
  names: readonly string[];
  /** The compiler puts it in each program that uses it, as a template or an inline function of C++. So the library is not always there when this is. */
  isCopied: boolean;
  /** Counts the sections of all the objects. The linker never changes the distances in one. */
  section: number;
  /** In the section. */
  offset: number;
  size: number;
  /** How many bytes are always the same. */
  fixed: number;
  /** Of those before the first link, `START` at most. */
  start: { size: number; hash: number };
  /** Of all the bytes that are always the same. 0 for data. */
  hash: number;
  links: readonly Link[];
}

/** What gander knows of one version of a library. */
export interface Library {
  /** Such as `glibc`. A program has one version of it. */
  name: string;
  /** Such as `2.36 of Debian 12`. */
  version: string | null;
  architecture: "x86-64";
  /** In the order of the objects and of their sections. */
  parts: readonly Part[];
  /** What the parts use and no part has. */
  outside: readonly string[];
}

export const START = 32;

const FIRST = 0x811c9dc5;

/** The hash of the first bytes, one byte after another. The one of no bytes is `FIRST_HASH`. */
export const FIRST_HASH = FIRST >>> 0;
export const addToHash = (hash: number, byte: number) => Math.imul(hash ^ byte, 0x01000193) >>> 0;

export function hashStart(bytes: Uint8Array, start: number, size: number): number {
  let hash = FIRST_HASH;
  for (let i = start; i < start + size; i++) hash = addToHash(hash, bytes[i]!);
  return hash;
}

/** The hash of all the bytes that are always the same. It is not like the one of the first bytes, because a short part has the same bytes in both. */
export function hashWhole(bytes: Uint8Array, offset: number, ranges: readonly (readonly [start: number, end: number])[]): number {
  let [a, b] = [FIRST | 0, 0x9e3779b9 | 0];
  for (const [start, end] of ranges) {
    for (let i = offset + start; i < offset + end; i++) {
      const byte = bytes[i]!;
      a = Math.imul(a ^ byte, 0x01000193);
      b = Math.imul((b << 5) ^ (b >>> 27) ^ byte, 0x5bd1e995);
    }
  }
  return ((b & ~0x7ff) | (a & 0x7ff)) >>> 0;
}

/** The ranges of a part that no link changes, in order. */
export function fixedRanges(size: number, links: readonly Pick<Link, "at" | "from" | "to">[]): [start: number, end: number][] {
  const ranges: [number, number][] = [];
  let at = 0;
  for (const link of links) {
    if (link.at + link.from > at) ranges.push([at, link.at + link.from]);
    at = Math.max(at, link.at + link.to);
  }
  if (at < size) ranges.push([at, size]);
  return ranges;
}
