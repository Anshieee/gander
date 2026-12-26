import { expect, test } from "bun:test";
import { REGISTERS } from "../run/liveValues.ts";
import { integerBytes } from "../run/integers.ts";
import { findAddress } from "../run/findAddress.ts";
import { parseCondition } from "./condition.ts";
import { parseMemoryRequest } from "./readMemory.ts";

/** rdi points to "hello", and the other registers are zero. */
async function holds(text: string, rdi = 0x1000n): Promise<boolean> {
  const condition = parseCondition(text);
  if ("problem" in condition) throw new Error(condition.problem);
  const memory = Buffer.from("hello\0rest of it");
  return condition(new Map(REGISTERS.map((name) => [name, integerBytes(name === "rdi" ? rdi : 0n)])), async (at, size) => (at >= 0x1000n && Number(at) + size <= 0x1000 + memory.length ? memory.subarray(Number(at) - 0x1000, Number(at) - 0x1000 + size) : null));
}

test("a condition compares registers, their lower half, memory and text", async () => {
  for (const text of ["rdi=0x1000", "rdi=4096", "rdi>5", "rdi<=0x1000", "rax=0", "rdi=text:hello", "rdi!=text:hell", "rdi+1=text:ello", "rdi:1=0x68"]) expect([text, await holds(text)]).toEqual([text, true]);
  for (const text of ["rdi=5", "rdi!=0x1000", "rdi=text:hello rest", "rdi:2=0x68", "rax:4=0", "rax=text:hello"]) expect([text, await holds(text)]).toEqual([text, false]);
  // The upper half of the register can have anything when the argument is an int.
  expect(await holds("edi=-1", 0xabcd_ffff_ffffn)).toBe(true);
  expect(await holds("rdi=-1", 0xabcd_ffff_ffffn)).toBe(false);
});

test("what is not a condition says so", () => {
  for (const text of ["rdi", "rdi=", "=5", "nothing=5", "rdi=hello", "rdi<text:a", "rdi:9=1"]) expect(parseCondition(text)).toEqual({ problem: expect.stringContaining(`${text} is not a condition`) });
});

test("the size can be a register, as in write(fd, rsi, rdx)", () => {
  expect(parseMemoryRequest("rsi:rdx")).toEqual({ text: "rsi", size: "rdx", isCode: false });
  expect(parseMemoryRequest("rip-2:20i")).toEqual({ text: "rip-2", size: "20", isCode: true });
});

test("what to read can be a name, also one of C++", () => {
  expect(parseMemoryRequest("counter")).toEqual({ text: "counter", size: null, isCode: false });
  expect(parseMemoryRequest("shop::total")).toEqual({ text: "shop::total", size: null, isCode: false });
  expect(parseMemoryRequest("shop::r8:rdx")).toEqual({ text: "shop::r8", size: "rdx", isCode: false });
});

test("a number is decimal without 0x, in places and in sizes", async () => {
  const registers = new Map(REGISTERS.map((name) => [name, integerBytes(0x1000n)]));
  expect(["rsp+16", "rsp+0x10", "rsp - 8 + 0x4", "4096"].map((text) => findAddress(text, registers))).toEqual([0x1010n, 0x1010n, 0xffcn, 0x1000n]);
  expect(await holds("rdi+4:1=0x6f")).toBe(true);
  expect(parseMemoryRequest("rsp+16:0x58")).toEqual({ text: "rsp+16", size: "0x58", isCode: false });
  for (const text of ["rsp:x", "rsp:", ":8", "counter:4:4", " ", ""]) expect(parseMemoryRequest(text)).toMatchObject({ problem: expect.stringContaining("is not something to read") });
  expect(parseMemoryRequest("rsp:4097")).toMatchObject({ problem: expect.stringContaining("is too much") });
});
