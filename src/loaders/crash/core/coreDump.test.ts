import { expect, test } from "bun:test";
import { CoreDump } from "./coreDump.ts";

/** A core dump with one note and nothing else. */
function coreWithNote(owner: string): Uint8Array {
  const bytes = new Uint8Array(64 + 56 + 12 + 12 + 336);
  const view = new DataView(bytes.buffer);
  bytes.set(Buffer.from("\x7fELF\x02\x01\x01", "latin1"));
  view.setUint16(16, 4, true);
  view.setUint16(18, 62, true);
  view.setBigUint64(32, 64n, true);
  view.setUint16(54, 56, true);
  view.setUint16(56, 1, true);
  view.setUint32(64, 4, true);
  view.setBigUint64(72, 120n, true);
  view.setBigUint64(96, BigInt(bytes.length - 120), true);
  view.setUint32(120, owner.length + 1, true);
  view.setUint32(124, 336, true);
  view.setUint32(128, 1, true);
  bytes.set(Buffer.from(owner), 132);
  return bytes;
}

test("a core dump of another system says which one it is from", () => {
  expect(CoreDump.read(coreWithNote("FreeBSD"))).toEqual({ problem: "the core dump is from FreeBSD, and only those of Linux are supported" });
  expect(CoreDump.read(coreWithNote("NetBSD-CORE"))).toEqual({ problem: "the core dump is from NetBSD, and only those of Linux are supported" });
});
