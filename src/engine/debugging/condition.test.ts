import { expect, test } from "bun:test";
import { REGISTERS } from "../run/liveValues.ts";
import { integerBytes } from "../run/integers.ts";
import { parseCondition } from "./condition.ts";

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
