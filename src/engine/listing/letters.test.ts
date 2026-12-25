import { expect, test } from "bun:test";
import { lettersIn } from "./letters.ts";

test("a number that is text says which one", () => {
  expect(lettersIn("cmp byte ptr [rcx], 0x6f", false)).toBe("'o'");
  expect(lettersIn("cmp r10b, 0x39", false)).toBe("'9'");
  expect(lettersIn("mov dword ptr [rdi], 0x3254524b", false)).toBe(`"KRT2"`);
  expect(lettersIn("movabs rax, 0x6f77206f6c6c6568", false)).toBe(`"hello wo"`);
  expect(lettersIn("cmp word ptr [rax], 0x5a4d", false)).toBe(`"MZ"`);
});

test("other numbers do not say anything", () => {
  expect(lettersIn("cmp eax, 0x6f", false)).toBeNull();
  expect(lettersIn("add al, 0x41", false)).toBeNull();
  expect(lettersIn("mov edi, 0x402041", true)).toBeNull();
  expect(lettersIn("or eax, 0x20202020", false)).toBeNull();
  expect(lettersIn("mov ax, 0x4141", false)).toBeNull();
  expect(lettersIn("cmp al, 9", false)).toBeNull();
  expect(lettersIn("mov rax, qword ptr [rdi + 0x41414141]", false)).toBeNull();
});
