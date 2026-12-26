import { expect, test } from "bun:test";
import { NO_CORRECTIONS } from "../corrections/corrections.ts";
import { at, discover } from "./testDiscover.ts";

/** gander takes code for a function when only a number in the data leads to it, and it is not aligned. */
function isFunction(hex: string): boolean {
  // 0: ret; 1 is not code; 2: the code
  return discover(`c3 06 ${hex}`, { fixedAddress: true }, BigUint64Array.of(at(2))).some(({ address }) => address === at(2));
}

test("a pointer to code without alignment leads to a function when the code uses only what a function gets", () => {
  expect(isFunction("488b07 c3")).toBeTrue(); // mov rax, [rdi]; ret
  expect(isFunction("488b03 c3")).toBeFalse(); // mov rax, [rbx]; ret
  expect(isFunction("4889fb 488b03 c3")).toBeTrue(); // mov rbx, rdi; mov rax, [rbx]; ret
  expect(isFunction("48895c24f8 c3")).toBeTrue(); // mov [rsp - 8], rbx; ret, which only keeps rbx
  expect(isFunction("55 4889e5 48895df8 5d c3")).toBeTrue(); // push rbp; mov rbp, rsp; mov [rbp - 8], rbx; pop rbp; ret, which keeps it too
  expect(isFunction("55 4889fd 48895df8 5d c3")).toBeFalse(); // the same with mov rbp, rdi, so it gives rbx to someone else
  expect(isFunction("53 488b03 5b c3")).toBeTrue(); // push rbx; mov rax, [rbx]; pop rbx; ret, which reads a variable that has no value
  expect(isFunction("488b00 c3")).toBeFalse(); // mov rax, [rax]; ret
  expect(isFunction("e8f9ffffff 488b00 c3")).toBeTrue(); // call 0; mov rax, [rax]; ret
  expect(isFunction("85ff 7404 488b03 c3 c3")).toBeFalse(); // test edi, edi; je +4; mov rax, [rbx]; ret; ret
});

test("it must also leave the stack as it was", () => {
  expect(isFunction("53 5b c3")).toBeTrue(); // push rbx; pop rbx; ret
  expect(isFunction("5b c3")).toBeFalse(); // pop rbx; ret
  expect(isFunction("53 c3")).toBeFalse(); // push rbx; ret
  expect(isFunction("4883ec08 4883c408 c3")).toBeTrue(); // sub rsp, 8; add rsp, 8; ret
  expect(isFunction("4883c408 c3")).toBeFalse(); // add rsp, 8; ret
  expect(isFunction("55 4889e5 4829fc c9 c3")).toBeTrue(); // push rbp; mov rbp, rsp; sub rsp, rdi; leave; ret
  expect(isFunction("55 4889e5 53 4829fc 488d65f8 5b 5d c3")).toBeTrue(); // the same with rbx: lea rsp, [rbp - 8]; pop rbx; pop rbp; ret
});

test("the cases of a switch are not functions, also when nothing calls the function of the switch", () => {
  // 16: cmp edi, 2; 19: jae 30; 21: mov eax, edi; 23: jmp [rax*8 + 0x2000]; 30: ret; 31: xor eax, eax; 33: ret; 34: ret
  const hex = `c3 ${"cc".repeat(15)} 83ff02 7309 89f8 ff24c500200000 c3 31c0c3 c3`;
  expect(discover(hex, { fixedAddress: true }, BigUint64Array.of(at(31), at(34))).map(({ address }) => address)).toEqual([at(0), at(16)]);
});

test("a pointer does not lead to a function where the user says that none starts", () => {
  const starts = (corrections = NO_CORRECTIONS) => discover("c3 06 c3", { fixedAddress: true }, BigUint64Array.of(at(2)), corrections).map(({ address }) => address);
  expect(starts()).toEqual([at(0), at(2)]);
  expect(starts({ ...NO_CORRECTIONS, starts: new Map([[at(2), false]]) })).toEqual([at(0)]);
});
