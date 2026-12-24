import { expect, test } from "bun:test";
import type { CallFrame } from "../../../loaders/index.ts";
import { evaluate } from "./expression.ts";
import { type RulesAt, unwind } from "./unwind.ts";

/** Registers with only the stack pointer and the address of the instruction. */
const at = (stack: bigint, pc: bigint) => Array.from({ length: 17 }, (_, i) => (i === 7 ? stack : i === 16 ? pc : 0n));
const memory = (words: Record<number, bigint>) => (address: bigint) => words[Number(address)] ?? null;
const returnsAt = (offset: bigint): CallFrame => ({
  frameAddress: { register: 7, offset }, registers: new Map([[16, { kind: "stored", offset: -8n }]]), returnRegister: 16, isSignalReturn: false, argumentsSize: 0n,
});

test("a call to an address without code keeps the caller", () => {
  const rulesAt: RulesAt = (pc) => (pc === 0n ? "notCode" : "unknown");
  expect(unwind(at(0x100n, 0n), memory({ 0x100: 0x5000n }), rulesAt)).toMatchObject({
    frames: [{ pc: 0n, isExact: true }, { pc: 0x5000n, isExact: false }], endedAt: 0x5000n,
  });
});

test("a damaged stack ends, and does not go in a circle", () => {
  const same = unwind(at(0x100n, 0x5000n), memory({ 0xf8: 0x5000n }), () => returnsAt(0n));
  expect(same.frames).toHaveLength(1);
  expect(unwind(at(0x100n, 0x5000n), () => 0x5000n, () => returnsAt(8n)).frames).toHaveLength(1000);
});

test("the expression of the PLT adds 8 after its push", () => {
  // rsp + 8 + ((rip & 15) >= 11) << 3, as GNU ld writes it.
  const plt = Uint8Array.fromHex("77088000" + "3f1a3b2a332422");
  const run = (pc: bigint) => evaluate(plt, { registers: at(0x100n, pc), load: () => null });
  expect([run(0x1016n), run(0x101bn)]).toEqual([0x108n, 0x110n]);
  expect(evaluate(Uint8Array.of(0x22), { registers: [], load: () => null })).toBeNull();
});

test("a call at the end of a function has the rules of that function, and not of the next one", () => {
  const asked: bigint[] = [];
  const rulesAt: RulesAt = (pc) => {
    asked.push(pc);
    return pc < 0x5005n ? returnsAt(8n) : "unknown";
  };
  unwind(at(0x100n, 0x5000n), memory({ 0x100: 0x5005n, 0x108: 0x6000n }), rulesAt);
  expect(asked).toEqual([0x5000n, 0x5004n, 0x5fffn]);
});
