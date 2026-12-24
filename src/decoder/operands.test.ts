import { expect, test } from "bun:test";
import { splitOperands } from "./operands.ts";

const registers = (text: string) => splitOperands(text).flatMap((part) => (part.kind === "register" ? part.register : []));

test("the parts of the operands give the same text", () => {
  expect(splitOperands("dword ptr fs:[rax*4 + 0x10], ecx")).toEqual([
    { kind: "size", text: "dword ptr" }, { kind: "other", text: " " }, { kind: "register", text: "fs", register: "fs" }, { kind: "other", text: ":[" },
    { kind: "register", text: "rax", register: "a" }, { kind: "other", text: "*" }, { kind: "number", text: "4" }, { kind: "other", text: " + " },
    { kind: "number", text: "0x10" }, { kind: "other", text: "], " }, { kind: "register", text: "ecx", register: "c" },
  ]);
});

test("all the names of a register are the same register", () => {
  expect(new Set(registers("rax, eax, ax, al, ah")).size).toBe(1);
  expect(new Set(registers("rsi, esi, si, sil")).size).toBe(1);
  expect(new Set(registers("r10, r10d, r10w, r10b")).size).toBe(1);
  expect(new Set(registers("zmm1, ymm1, xmm1")).size).toBe(1);
  expect(new Set(registers("rbx, rbp, r8, r9, xmm1, xmm10, st(0), st(1)")).size).toBe(8);
});
