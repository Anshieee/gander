import { expect, test } from "bun:test";
import { encodePacket, PacketReader } from "./packets.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a packet has the sum of its bytes, and hides those that have a meaning", () => {
  expect(encodePacket("OK")).toEqual(bytes("$OK#9a"));
  expect(encodePacket("X0,4:", Uint8Array.of(0x23, 0x24, 0x7d, 0x2a))).toEqual(bytes("$X0,4:}\x03}\x04}]}\n#84"));
});

test("packets arrive in any pieces, with other things between them", () => {
  const all = bytes("+$OK#9a+$T05thread:1;#07$#00");
  for (let size = 1; size <= all.length; size++) {
    const reader = new PacketReader();
    const found: string[] = [];
    for (let at = 0; at < all.length; at += size) found.push(...reader.read(all.subarray(at, at + size)));
    expect(found).toEqual(["OK", "T05thread:1;", ""]);
  }
});

test("a packet can say how many times a letter is there", () => {
  // As gdbserver writes them: `*` and a space is three more.
  expect([...new PacketReader().read(bytes("$0* 1}\x03#00"))]).toEqual(["00001#"]);
});
