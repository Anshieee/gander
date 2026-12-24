import { expect, test } from "bun:test";
import { openDecoder } from "../../decoder/index.ts";
import type { Image } from "../../loaders/index.ts";
import { address, fileOffset } from "../../shared/index.ts";
import { Code } from "../code/code.ts";
import { discoverFunctions } from "./discover.ts";

const decoder = await openDecoder();
const BASE = 0x1000n;
const at = (offset: number) => address(BASE + BigInt(offset));

/** Discovers functions in code at 0x1000. The first byte is the entry point. */
function discover(hex: string, imports: Image["imports"] = []) {
  const bytes = Uint8Array.fromHex(hex.replaceAll(/\s/g, ""));
  const size = BigInt(bytes.length);
  const mappings = [{ address: address(BASE), size, source: { offset: fileOffset(0n), size }, permissions: { read: true, write: false, execute: true } }];
  const image: Image = {
    architecture: "x86-64", entry: at(0), mappings, sections: [], symbols: [], imports, coverage: [], diagnostics: [],
    functionHints: [{ address: at(0), origin: "entry" }],
    details: { format: "elf", elf: { type: "executable", interpreter: null, needed: [], soname: null, buildId: null, relocations: [], otherSymbols: [] } },
  };
  return discoverFunctions(new Code(decoder, mappings, bytes), image);
}

const code = { kind: "code", calls: [], computedJumps: [], invalid: [] } as const;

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
  const callStub = (name: string) => discover("e802000000 c3 cc f30f1efa ff25ef000000", [
    { name, kind: "function", optional: false, from: { kind: "any" }, slots: [at(0x100)] },
  ]);
  const [caller, stub] = callStub("puts");
  expect(stub).toMatchObject({ kind: "importStub", address: at(7), size: 10, import: { name: "puts" } });
  expect(caller).toMatchObject({ ranges: [{ address: at(0), size: 6 }], calls: [{ from: at(0), to: { kind: "import", import: { name: "puts" } } }] });
  expect(callStub("exit")[0]).toMatchObject({ ranges: [{ address: at(0), size: 5 }] });
});
