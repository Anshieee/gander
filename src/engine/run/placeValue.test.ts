import { expect, test } from "bun:test";
import type { Place } from "../../loaders/index.ts";
import { type CallState, type PlaceSource, placeValue } from "./placeValue.ts";

const source: PlaceSource = { read: (_, size) => new Uint8Array(size).fill(7), toRun: (at) => at, given: () => null, isChangedByCalls: (_, register) => register === "rdi" };
const vectors = new Map([["xmm1", new Uint8Array(16).fill(9)]]);
const call = (isExact: boolean): CallState => ({ pc: 0n, isExact, registers: Array.from({ length: 17 }, (_, i) => BigInt(i)), frameAddress: 0x100n, vectors });
const inRegister = (register: string): Place => ({ kind: "register", register });
const LOST = [{ size: 1, missing: "(not saved)" }];

test("a register that a call can change is known only when the variable is still there after the call", () => {
  const value = (register: string, isExact: boolean, isKept: boolean) => {
    const found = placeValue(inRegister(register), 1, call(isExact), isKept, source);
    return found.kind === "pieces" ? found.pieces : null;
  };
  for (const [register, byte] of [["rdi", 5], ["xmm1", 9]] as const) {
    expect(value(register, false, false)).toEqual(LOST);
    expect(value(register, false, true)).toEqual([{ size: 1, bytes: Uint8Array.of(byte) }]);
    expect(value(register, true, false)).toEqual([{ size: 1, bytes: Uint8Array.of(byte) }]);
  }
  expect(value("rbx", false, false)).toEqual([{ size: 1, bytes: Uint8Array.of(3) }]);
});

test("a variable can have parts in several places, and some that the compiler removed", () => {
  const place: Place = { kind: "pieces", pieces: [{ size: 2, place: { kind: "callFrame", offset: -8n } }, { size: 1, place: null }, { size: 1, place: { kind: "constant", value: -1n } }] };
  expect(placeValue(place, 4, call(true), true, source)).toEqual({ kind: "pieces", pieces: [{ size: 2, bytes: Uint8Array.of(7, 7) }, { size: 1, missing: "(optimized out)" }, { size: 1, bytes: Uint8Array.of(255) }] });
});

test("an expression gives a value or an address", () => {
  const expression = Uint8Array.of(0x9c, 0x11, 0x78, 0x22); // the call frame, minus 8
  expect(placeValue({ kind: "computed", expression, isValue: false }, 4, call(true), true, source)).toEqual({ kind: "memory", at: 0xf8n });
  expect(placeValue({ kind: "computed", expression, isValue: true }, 2, call(true), true, source)).toEqual({ kind: "pieces", pieces: [{ size: 2, bytes: Uint8Array.of(0xf8, 0) }] });
});
