import { expect, test } from "bun:test";
import type { Image } from "../loaders/index.ts";
import { address, fileOffset } from "../shared/index.ts";
import { Memory } from "./memory.ts";

const permissions = { read: true, write: true, execute: false };

/** A kernel has data at 0 and code close to the end of the address space. */
const HIGH = 0xffffffff81000000n;
const image = {
  mappings: [
    { address: address(0n), size: 0x10n, source: null, permissions },
    { address: address(HIGH), size: 0x20n, source: { offset: fileOffset(0n), size: 0x10n }, permissions },
  ],
  pointers: [{ at: address(HIGH + 4n), to: address(0x1122334455667788n) }], imports: [], coverage: [],
  choices: [], variableSlots: [], sealed: [],
} as unknown as Image;
const memory = new Memory(image, new Uint8Array(0x10).fill(0xaa));

test("the offsets of addresses that are far apart are small and exact", () => {
  for (const [at, offset] of [[0n, 0], [0xfn, 0xf], [HIGH, 0x10], [HIGH + 1n, 0x11], [HIGH + 0x1fn, 0x2f]] as const) {
    expect(memory.offsetOf(address(at))).toBe(offset);
    expect(memory.addressOf(offset)).toBe(address(at));
  }
  expect(memory.offsetOf(address(0x10n))).toBeNull();
});

test("the loaded bytes have the pointers and the zeros, also when a pointer is only partly inside", () => {
  expect(memory.readLoaded(address(HIGH), 0x14).toHex()).toBe("aaaaaaaa8877665544332211aaaaaaaa00000000");
  expect(memory.readLoaded(address(HIGH + 6n), 4).toHex()).toBe("66554433");
  expect(memory.readLoaded(address(HIGH + 2n), 4).toHex()).toBe("aaaa8877");
  expect(memory.isZero(address(HIGH + 0x10n), 0x10)).toBe(true);
});

test("a range has something of the system also when only the end of a pointer is there", () => {
  expect([[HIGH, 4], [HIGH, 5], [HIGH + 11n, 1], [HIGH + 12n, 4]].map(([at, size]) => memory.isWritten(address(at as bigint), size as number))).toEqual([false, true, true, false]);
});
