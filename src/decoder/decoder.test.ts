import { expect, test } from "bun:test";
import { address } from "../shared/index.ts";
import { openDecoder } from "./index.ts";

const decoder = await openDecoder();
const start = address(0xffffffff81000000n);
const load = (hex: string) => decoder.load(start, Uint8Array.fromHex(hex.replaceAll(" ", "")));

test("each instruction says where the program goes next", () => {
  // je +2; call +0; jmp rax
  expect(load("7402 e800000000 ffe0 90").block(0)).toEqual([
    { offset: 0, size: 2, flow: { kind: "conditionalJump", to: address(start + 4n) }, memory: null },
    { offset: 2, size: 5, flow: { kind: "call", to: address(start + 7n) }, memory: null },
    { offset: 7, size: 2, flow: { kind: "jump", to: null }, memory: null },
  ]);
  for (const [bytes, kind] of [["c3", "return"], ["0f0b", "stop"], ["cc", "stop"], ["06", "invalid"]] as const) {
    expect(load(`${bytes} 90`).block(0).map(({ flow }) => flow)).toEqual([{ kind }]);
  }
});

test("memory is the address in the image, and not one in the thread or in a register", () => {
  // lea rax, [rip+0x10]; mov rax, fs:[0x28]; mov rax, [rbx+8]; jmp [rip-6]
  const code = load("488d0510000000 64488b042528000000 488b4308 ff25faffffff");
  expect(code.block(0).map(({ memory }) => memory)).toEqual([address(start + 0x17n), null, null, address(start + 0x14n)]);
  expect(code.text(16)).toEqual({ mnemonic: "mov", operands: "rax, qword ptr [rbx + 8]" });
});

test("a long block continues where the last part ended", () => {
  const code = load("90".repeat(300) + "c3");
  const first = code.block(0);
  const last = first.at(-1)!;
  expect(last.flow).toEqual({ kind: "next" });
  expect(first.length + code.block(last.offset + last.size).length).toBe(301);
});
