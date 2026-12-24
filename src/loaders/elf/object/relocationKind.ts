/** What the relocations of x86-64 for a linker write. The numbers are those of the x86-64 psABI. */
export interface RelocationKind {
  /** In bytes. */
  size: 1 | 2 | 4 | 8;
  /** "address": the symbol. "slot": a place with the address of the symbol. "thread": how far a thread variable is from the first one, or from the last one with `fromEnd`. */
  value: "address" | "slot" | "thread" | "size";
  /** It counts from the place that the linker writes. */
  isRelative?: boolean;
  fromEnd?: boolean;
  /** It writes nothing about the slot of an address, because it is one of a thread variable. */
  isThreadSlot?: boolean;
}

export const NOTHING = new Set([0, 34, 35]); // 34 and 35 only mark a call for thread variables

export const KINDS: ReadonlyMap<number, RelocationKind> = new Map([
  [1, { size: 8, value: "address" }],
  [2, { size: 4, value: "address", isRelative: true }],
  [4, { size: 4, value: "address", isRelative: true }], // a call
  [9, { size: 4, value: "slot", isRelative: true }],
  [10, { size: 4, value: "address" }],
  [11, { size: 4, value: "address" }],
  [12, { size: 2, value: "address" }],
  [13, { size: 2, value: "address", isRelative: true }],
  [14, { size: 1, value: "address" }],
  [15, { size: 1, value: "address", isRelative: true }],
  [17, { size: 8, value: "thread" }],
  [18, { size: 8, value: "thread", fromEnd: true }],
  [19, { size: 4, value: "slot", isRelative: true, isThreadSlot: true }],
  [20, { size: 4, value: "slot", isRelative: true, isThreadSlot: true }],
  [21, { size: 4, value: "thread" }],
  [22, { size: 4, value: "slot", isRelative: true, isThreadSlot: true }],
  [23, { size: 4, value: "thread", fromEnd: true }],
  [24, { size: 8, value: "address", isRelative: true }],
  [32, { size: 4, value: "size" }],
  [33, { size: 8, value: "size" }],
  [41, { size: 4, value: "slot", isRelative: true }],
  [42, { size: 4, value: "slot", isRelative: true }],
  [43, { size: 4, value: "slot", isRelative: true }],
] satisfies [number, RelocationKind][]);
