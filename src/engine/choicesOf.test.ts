import { expect, test } from "bun:test";
import { openDecoder } from "../decoder/index.ts";
import { address } from "../shared/index.ts";
import { choicesOf } from "./choicesOf.ts";
import type { Memory } from "./memory.ts";

const CODE = 0x1000n;

test("a resolver can choose what each of its paths has, and not a variable", async () => {
  const code = Uint8Array.fromHex([
    "488d05f90f0000", // 1000: lea rax, [rip+0xff9]   0x2000
    "488d0df20f0100", // 1007: lea rcx, [rip+0x10ff2] 0x12000, a variable
    "7501", //           100e: jne 0x1011
    "c3", //             1010: ret
    "488d05e81f0000", // 1011: lea rax, [rip+0x1fe8]  0x3000
    "ebf6", //           1018: jmp 0x1010
    "488d05df2f0000", // 101a: lea rax, [rip+0x2fdf]  0x4000, the next function
  ].join(""));
  const memory = { read: () => code, mappingOf: (at: bigint) => ({ permissions: { execute: at < 0x10000n } }) } as unknown as Memory;
  expect(choicesOf(await openDecoder(), memory, address(CODE))).toEqual([address(0x2000n), address(0x3000n)]);
});
