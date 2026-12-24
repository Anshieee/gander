import { expect, test } from "bun:test";
import { address } from "../../shared/index.ts";
import { findConventions } from "./goConventions.ts";

const NORMAL = { kind: 0, flags: 0 }, MADE = { kind: 22, flags: 1 }, ASSEMBLY = { kind: 0, flags: 4 };
const conventions = (...functions: [string, typeof NORMAL][]) => [...findConventions(functions.map(([name, traits], i) => ({ name, address: address(BigInt(i)), ...traits }))).values()] as string[];

test("assembly has its arguments on the stack, but for some functions of the runtime", () => {
  expect(conventions(["main.main", NORMAL], ["main.first", ASSEMBLY], ["runtime.memmove", ASSEMBLY], ["crypto/md5.block", ASSEMBLY], ["internal/chacha8rand.block", ASSEMBLY])).toEqual(["goRegisters", "goStack", "goRegisters", "goStack", "goRegisters"]);
});

test("the function that Go made has its arguments where the other one with its name does not", () => {
  expect(conventions(["runtime.memmove", MADE], ["runtime.memmove", ASSEMBLY], ["main.first", MADE], ["main.first", ASSEMBLY])).toEqual(["goStack", "goRegisters", "goRegisters", "goStack"]);
  expect(conventions(["main.(*T).Get", MADE], ["main.(*T).Get", NORMAL], ["main.(*U).Get", MADE])).toEqual(["goStack", "goRegisters", "goRegisters"]);
});

test("a million functions with the same name take little time", () => {
  const all = Array.from({ length: 1_000_000 }, (_, i) => ({ name: "same", address: address(BigInt(i)), ...(i % 2 ? MADE : ASSEMBLY) }));
  expect(findConventions(all).size).toBe(1_000_000);
});
