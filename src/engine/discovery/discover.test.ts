import { expect, test } from "bun:test";
import { openDecoder } from "../../decoder/index.ts";
import type { Image } from "../../loaders/index.ts";
import { address, fileOffset } from "../../shared/index.ts";
import { Code } from "../code/code.ts";
import { Memory } from "../memory.ts";
import { Functions } from "./functions.ts";

const decoder = await openDecoder();
const BASE = 0x1000n;
const at = (offset: number) => address(BASE + BigInt(offset));

/** Discovers functions in code at 0x1000, with data at 0x2000. The first byte is the entry point. */
function discover(hex: string, {
  fixedAddress = false, imports = [], codeExtents = [], pointers = [], sections = [], functionHints = [{ address: at(0), origin: "entry" }],
}: Partial<Image> = {}, data = new BigUint64Array()) {
  const code = Uint8Array.fromHex(hex.replaceAll(/\s/g, ""));
  const bytes = new Uint8Array([...code, ...new Uint8Array(data.buffer)]);
  const map = (at: bigint, from: number, length: number, execute: boolean) => ({
    address: address(at), size: BigInt(length), source: { offset: fileOffset(BigInt(from)), size: BigInt(length) }, permissions: { read: true, write: false, execute },
  });
  const mappings = [map(BASE, 0, code.length, true), map(0x2000n, code.length, data.byteLength, false)];
  const image: Image = {
    architecture: "x86-64", fixedAddress, entry: at(0), mappings, sections, symbols: [], imports, coverage: [], diagnostics: [], landingPads: [], codeExtents, pointers, functionHints, debugSections: [],
    details: { format: "elf", elf: { type: "executable", interpreter: null, needed: [], soname: null, buildId: null, relocations: [], otherSymbols: [] } },
  };
  const open = () => new Functions(new Code(decoder, image, bytes), new Memory(image, bytes), image, []);
  const functions = open();
  for (const _ of functions.discover());
  const restored = open();
  restored.restore(functions.result!);
  expect([...restored]).toEqual([...functions]);
  return [...functions];
}

const code = { kind: "code", otherEntries: [], calls: [], switches: [], computedJumps: [], invalid: [] } as const;

test("a function follows both sides of a condition, and leaves out what nothing reaches", () => {
  // 0: je 4; 2: jmp 6; 4: ret; 5: int3; 6: ret
  expect(discover("7402 eb02 c3 cc c3")).toEqual([{ ...code, address: at(0), ranges: [{ address: at(0), size: 5 }, { address: at(6), size: 1 }] }]);
});

test("a function ends where a later call shows that another one starts", () => {
  // 0: call 7; 5: nop; 6: nop; 7: ret. The first walk runs into 7 before it knows that it is a function.
  expect(discover("e802000000 90 90 c3")).toEqual([
    { ...code, address: at(0), ranges: [{ address: at(0), size: 7 }], calls: [{ from: at(0), to: { kind: "function", address: at(7) } }] },
    { ...code, address: at(7), ranges: [{ address: at(7), size: 1 }] },
  ]);
});

test("jumps that the program computes and bytes that are not code are part of the result", () => {
  // 0: je 4; 2: jmp rax; 4: not an instruction
  expect(discover("7402 ffe0 06")).toEqual([{ ...code, address: at(0), ranges: [{ address: at(0), size: 4 }], computedJumps: [at(2)], invalid: [at(4)] }]);
});

test("the code after a call to an import continues only if the import returns", () => {
  // 0: call 7; 5: ret; 6: int3; 7: endbr64; 11: jmp [slot]
  const callStub = (name: string) => discover("e802000000 c3 cc f30f1efa ff25ef000000", { imports: [
    { name, kind: "function", optional: false, from: { kind: "any" }, slots: [at(0x100)] },
  ] });
  const [caller, stub] = callStub("puts");
  expect(stub).toMatchObject({ kind: "stub", address: at(7), size: 10, to: { kind: "import", import: { name: "puts" } } });
  expect(caller).toMatchObject({ ranges: [{ address: at(0), size: 6 }], calls: [{ from: at(0), to: { kind: "import", import: { name: "puts" } } }] });
  expect(callStub("exit")[0]).toMatchObject({ ranges: [{ address: at(0), size: 5 }] });
});

test("the code after a call to a function that never returns is not part of the caller", () => {
  // 0: call 16; 5: call 14; 10: nop; 11: ret; 12: int3; 13: int3; 14: jmp 17; 16: ret; 17: ud2
  const code = "e80b000000 e804000000 90 c3 cccc eb01 c3";
  const functionHints = [at(0), at(17)].map((address) => ({ address, origin: "entry" }) as const);
  const starts = (hex: string) => discover(hex, { functionHints }).map((found) => found.kind === "code" && found.ranges);
  const others = [[{ address: at(14), size: 2 }], [{ address: at(16), size: 1 }]];
  expect(starts(`${code} 0f0b`)).toEqual([[{ address: at(0), size: 10 }], ...others, [{ address: at(17), size: 2 }]]);
  expect(starts(`${code} c3`)).toEqual([[{ address: at(0), size: 12 }], ...others, [{ address: at(17), size: 1 }]]);
});

test("a function never returns when all its paths end, and gander knows how", () => {
  // 0: call 8; 5: nop; 6: ret; 7: int3; 8: the function. `next`: where another one starts.
  const isEndless = (hex: string, next?: number) => {
    const functionHints = [at(0), ...(next ? [at(next)] : [])].map((address) => ({ address, origin: "entry" }) as const);
    const [caller] = discover(`e803000000 90 c3 cc ${hex}`, { functionHints });
    return caller!.kind === "code" && caller!.ranges[0]!.size === 5;
  };
  expect([isEndless("0f0b"), isEndless("ebfe")]).toEqual([true, true]); // ud2; a loop
  // A jump that the program computes, bytes that are not code, one that goes on in the next function, and one where the code ends.
  expect([isEndless("ffe0"), isEndless("06"), isEndless("90 0f0b", 9), isEndless("90")]).toEqual([false, false, false, false]);
});

test("a call through a stub or a slot can also go to a function that never returns", () => {
  // 0: call 16; 5: jmp 24; 7: call [0x2000]; 13: jmp 24; 15: int3; 16: jmp [0x2000]; 22: ud2; 24: ret. Nothing gets to the last one.
  const found = discover("e80b000000 eb11 ff15f30f0000 eb09 cc ff25ea0f0000 0f0b c3", {
    functionHints: [at(0), at(7)].map((address) => ({ address, origin: "entry" })), pointers: [{ at: address(0x2000n), to: at(22), slot: true }],
  }, new BigUint64Array(1));
  expect(found).toMatchObject([{ ranges: [{ size: 5 }] }, { ranges: [{ size: 6 }] }, { kind: "stub" }, { ranges: [{ size: 2 }] }]);
});

test("a jump can go inside a function that only a call shows", () => {
  // 0: call 10; 5: jmp 11; 7: ret; 8: int3; 9: int3; 10: nop; 11: ret
  const functionHints = [at(0), at(7)].map((address) => ({ address, origin: "entry" }) as const);
  expect(discover("e805000000 eb04 c3 cccc 90 c3", { functionHints }).map(({ address }) => address)).toEqual([at(0), at(7), at(10)]);
});

test("a part of a function that is far from it can jump back to its middle", () => {
  const functionHints = [at(0), at(4)].map((address) => ({ address, origin: "entry" }) as const);
  const ranges = (hex: string) => discover(hex, { functionHints }).map((found) => found.kind === "code" && found.ranges);
  const others = [[{ address: at(4), size: 1 }], [{ address: at(8), size: 2 }]];
  // 0: je 8; 2: nop; 3: ret; 4: ret; 5: int3...; 8: jmp 3
  expect(ranges("7406 90 c3 c3 cccccc ebf9")).toEqual([[{ address: at(0), size: 4 }], ...others]);
  // 0: jmp 8; 2: int3; 3: ret; 4: ret; 5: int3...; 8: jmp 3. Only the other part leads to 3.
  expect(ranges("eb06 cc c3 c3 cccccc ebf9")).toEqual([[{ address: at(0), size: 2 }, { address: at(3), size: 1 }], ...others]);
});

test("a jump to code that another function has goes to a new one only when it looks like the start of a function", () => {
  // 0: jmp 16 or 17; 2: jmp 16 or 17; 4: int3...; 16: int3 or ret; 17: ret
  const functionHints = [at(0), at(2)].map((address) => ({ address, origin: "entry" }) as const);
  const starts = (hex: string) => discover(hex, { functionHints }).map(({ address }) => address);
  expect(starts(`eb0e eb0c ${"cc".repeat(12)} c3`)).toEqual([at(0), at(2), at(16)]);
  expect(starts(`eb0f eb0d ${"cc".repeat(13)} c3`)).toEqual([at(0), at(2)]);
});

test("code reaches a function of the image through a slot, but another pointer can change", () => {
  // 0: call 12; 5: call [0x2000]; 11: ret; 12: jmp [0x2000]; 18: ret
  const callsWith = (slot: boolean) => discover("e807000000 ff15f50f0000 c3 ff25ee0f0000 c3", { pointers: [{ at: address(0x2000n), to: at(18), slot }] });
  const target = { kind: "function", address: at(18) } as const;
  expect(callsWith(true)).toMatchObject([{ calls: [{ from: at(0), to: target }, { from: at(5), to: target }] }, { kind: "stub", address: at(12), size: 6, to: target }, { address: at(18) }]);
  expect(callsWith(false)).toMatchObject([{ calls: [{ to: { kind: "function", address: at(12) } }, { to: { kind: "computed" } }] }, { kind: "code", address: at(12) }, { address: at(18) }]);
});

test("a switch with a table of addresses has one case for each value that passes the check", () => {
  // 0: cmp edi, 2; 3: jae 14; 5: mov eax, edi; 7: jmp [rax*8 + 0x2000]; 14: ret; 15: ret; 16: ret
  const [entry] = discover("83ff02 7309 89f8 ff24c500200000 c3 c3 c3", {}, BigUint64Array.of(at(15), at(16), at(14)));
  expect(entry).toEqual({
    ...code, address: at(0), ranges: [{ address: at(0), size: 17 }],
    switches: [{ from: at(7), table: address(0x2000n), targets: [at(15), at(16)], size: "checked" }],
  });
});

test("a table without a check ends where the code points to other data", () => {
  // 0: mov eax, [0x2010]; 7: jmp [rdi*8 + 0x2000]; 14: ret; 15: ret
  const [entry] = discover("8b042510200000 ff24fd00200000 c3 c3", {}, BigUint64Array.of(at(14), at(15), at(14)));
  expect(entry).toMatchObject({ switches: [{ targets: [at(14), at(15)], size: "inferred" }], computedJumps: [] });
});

test("a jump into the middle of a function that the file describes does not start a new one", () => {
  // 0: jmp 5; 2: int3; 3: ret; 4: int3; 5: ret. The function at 3 has three bytes.
  const functionHints = [0, 3].map((offset) => ({ address: at(offset), origin: "symbol" as const }));
  const found = discover("eb03 cc c3 cc c3", { functionHints, codeExtents: [{ start: at(3), size: 3n }] });
  expect(found).toMatchObject([{ address: at(0), calls: [{ to: { kind: "insideFunction", address: at(5), function: at(3) } }] }, { address: at(3) }]);
  expect(discover("eb03 cc c3 cc c3", { functionHints }).map(({ address }) => address)).toEqual([at(0), at(3), at(5)]);
});

test("a jump to a stub finds it, also when the file describes all the stubs as one function", () => {
  // 0: jmp 8; 2: jmp [0x2000]; 8: jmp [0x2008]
  const imports: Image["imports"] = [{ name: "puts", kind: "function", optional: false, from: { kind: "any" }, slots: [address(0x2008n)] }];
  const functionHints = [0, 2].map((offset) => ({ address: at(offset), origin: "unwindTable" as const }));
  const found = discover("eb06 ff25f80f0000 ff25fa0f0000", { imports, functionHints, codeExtents: [{ start: at(2), size: 12n }] });
  expect(found).toMatchObject([{ address: at(0), calls: [{ to: { kind: "import" } }] }, { address: at(2) }, { kind: "stub", address: at(8) }]);
});

test("a pointer leads to a function, unless other code already reaches the place or it is data", () => {
  // 0: jmp 3; 2: int3; 3: ret; 4: ret
  const pointers = [3, 4].map((to) => ({ at: address(0x2000n), to: at(to), slot: false }));
  expect(discover("eb01 cc c3 c3", { pointers }).map(({ address }) => address)).toEqual([at(0), at(4)]);
  const sections = [{ name: ".text", address: at(0), size: 4n, offset: null, hasCode: true }];
  expect(discover("eb01 cc c3 c3", { pointers, sections }).map(({ address }) => address)).toEqual([at(0)]);
});

test("a function is found when the code computes its address", () => {
  // 0: lea rdi, [rip + 1]; 7: ret; 8: ret
  expect(discover("488d3d01000000 c3 c3").map(({ address }) => address)).toEqual([at(0), at(8)]);
});

test("main is the first argument of __libc_start_main, at any address", () => {
  // 0: mov rdi, 0x100f; 7: call [0x2000]; 13: int3; 14: int3; 15: ret
  const found = (name: string) => discover("48c7c70f100000 ff15f30f0000 cc cc c3", {
    fixedAddress: true, imports: [{ name, kind: "function", optional: false, from: { kind: "any" }, slots: [address(0x2000n)] }],
  }, new BigUint64Array(1)).map(({ address }) => address);
  expect(found("__libc_start_main")).toEqual([at(0), at(15)]);
  expect(found("puts")).toEqual([at(0)]); // the number can be anything
});

test("a jump to a register goes to the address that the function put there", () => {
  // 0: mov eax, 0x1009; 5: jmp rax; 7: int3; 8: int3; 9: ret
  expect(discover("b809100000 ffe0 cc cc c3")).toMatchObject([{ ranges: [{ address: at(0), size: 7 }, { address: at(9), size: 1 }], computedJumps: [] }]);
});

test("in an image that never moves, a number can be the address of a function", () => {
  // 0: mov edi, 0x1010; 5: ret; int3 until 16; 16: ret; int3 until 32; 32: ret; int3 until 48; 48: ret; int3 until 63; 63: ret; 64: ret
  const hex = `bf10100000 c3 ${"cc".repeat(10)} c3 ${"cc".repeat(15)} c3 ${"cc".repeat(15)} c3 ${"cc".repeat(14)} c3 c3`;
  // 40 is not aligned, and 64 has no padding before it. The slot of the import is not a pointer.
  const data = BigUint64Array.of(at(32), at(40), at(48), at(64));
  const imports: Image["imports"] = [{ name: "puts", kind: "function", optional: false, from: { kind: "any" }, slots: [address(0x2010n)] }];
  expect(discover(hex, { fixedAddress: true, imports }, data).map(({ address }) => address)).toEqual([at(0), at(16), at(32)]);
  expect(discover(hex, { imports }, data).map(({ address }) => address)).toEqual([at(0)]);
});
