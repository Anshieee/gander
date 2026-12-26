import { expect, test } from "bun:test";
import type { Image } from "../../loaders/index.ts";
import { address, fileOffset } from "../../shared/index.ts";
import { Memory } from "../memory.ts";
import { Candidates } from "./candidates.ts";
import { FIRST_HASH, addToHash, fixedRanges, hashWhole, type Part } from "./library.ts";
import { Program } from "./program.ts";

test("a function that reads a table is not one where the linker could not have written that", () => {
  // mov edx, edx; jmp [rip + a place in the table]: only two bytes are always the same.
  const links = [{ at: 4, kind: "table", from: -2, to: 4, distance: 4, target: null }] as const;
  const isThere = (hex: string) => {
    const bytes = Uint8Array.fromHex(hex.replaceAll(" ", ""));
    const size = BigInt(bytes.length);
    const mappings = [{ address: address(0x1000n), size, source: { offset: fileOffset(0n), size }, permissions: { read: true, write: false, execute: true } }];
    const program = new Program({ mappings }, new Memory({ mappings, pointers: [], imports: [], choices: [], variableSlots: [], sealed: [], coverage: [] } as unknown as Image, bytes));
    const part: Part = {
      kind: "code", names: ["jump_far"], isCopied: false, section: 0, offset: 0, size: 8, fixed: 2, links,
      start: { size: 2, hash: addToHash(addToHash(FIRST_HASH, 0x89), 0xd2) }, hash: hashWhole(Uint8Array.of(0x89, 0xd2), 0, fixedRanges(8, links).slice(0, 1)),
    };
    return new Candidates(program, [part]).at(0).length === 1;
  };
  expect(isThere("89d2 ff25 00100000")).toBe(true);
  expect(isThere("89d2 e9 00100000 90")).toBe(true); // the linker made it a jump to the place
  expect(isThere("89d2 4889 5c240890")).toBe(false);
});
