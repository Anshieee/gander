import { expect, test } from "bun:test";
import { address, fileOffset } from "../../shared/index.ts";
import type { Mapping } from "../image/mapping.ts";
import { RELATIVE } from "./details.ts";
import { ElfFile } from "./elfFile.ts";
import { readGoFunctions } from "./goFunctions.ts";

// The corpus has real programs of each version. Here the code is at 0x1000 and the data, with the table, at 0x2000.
const TABLE = 0x40, MODULE = 0x140;

/** `magic`: the version of the table, with the functions `main.add` at 0x1010 and `main.main` at 0x1020. */
function build(magic: number, textStart: bigint) {
  const bytes = new Uint8Array(0x200);
  const view = new DataView(bytes.buffer, TABLE);
  view.setUint32(0, magic, true);
  view.setUint8(7, 8);
  view.setBigUint64(8, 2n, true);
  view.setBigUint64(24, textStart, true);
  const names = 72, functions = 96;
  view.setBigUint64(32, BigInt(names), true);
  view.setBigUint64(64, BigInt(functions), true);
  bytes.set(new TextEncoder().encode("main.add\0main.main\0"), TABLE + names);
  // The address of each function and the place of its description, and then the end.
  [0x10, 32, 0x20, 40, 0x30].forEach((value, i) => view.setUint32(functions + i * 4, value, true));
  [[32, 0x10, 0], [40, 0x20, 9]].forEach(([at, start, name]) => { view.setUint32(functions + at!, start!, true); view.setInt32(functions + at! + 4, name!, true); view.setUint32(functions + at! + 16, 1, true); });
  new DataView(bytes.buffer).setBigUint64(MODULE, 0x2000n + BigInt(TABLE), true);
  new DataView(bytes.buffer).setBigUint64(MODULE + 160, 0x1010n, true);
  return bytes;
}

const mapping = (start: bigint, execute: boolean): Mapping => ({ address: address(start), size: 0x200n, source: { offset: fileOffset(0n), size: 0x200n }, permissions: { read: true, write: false, execute } });
const mappings = [mapping(0x1000n, true), mapping(0x2000n, false)];

function read(bytes: Uint8Array, relocations: Parameters<typeof readGoFunctions>[3] = []) {
  const file = new ElfFile(bytes);
  const section = { name: ".gopclntab", type: 1, flags: 2n, address: 0x2000n + BigInt(TABLE), offset: BigInt(TABLE), size: 0xc0n, link: 0, info: 0, alignment: 1n };
  const { symbols, conventions } = readGoFunctions(file, [section], mappings, relocations);
  const functions = symbols.map(({ name, address, size }) => [name, Number(address), Number(size)]);
  return { functions, conventions: [...conventions.values()] as string[], problems: file.diagnostics.map(({ problem }) => problem) };
}

const FOUND = { functions: [["main.add", 0x1010, 16], ["main.main", 0x1020, 16]], conventions: ["goStack", "goStack"], problems: [] as string[] };

test("the table of Go gives the functions, and also when only the module says where the code is", () => {
  expect(read(build(0xfffffff1, 0x1000n))).toEqual(FOUND);
  expect(read(build(0xfffffff1, 0n))).toEqual(FOUND);
  const moved = build(0xfffffff1, 0n).fill(0, MODULE);
  expect(read(moved)).toEqual({ functions: [], conventions: [], problems: ["the program does not say where its code starts"] });
  // An image that moves has the addresses in its relocations.
  const relocation = (at: number, to: bigint) => ({ address: address(0x2000n + BigInt(at)), type: RELATIVE, symbol: 0, addend: to });
  expect(read(moved, [relocation(MODULE, 0x2000n + BigInt(TABLE)), relocation(MODULE + 160, 0x1010n)])).toEqual(FOUND);
});

test("the kinds and the flags say which functions take their arguments in registers", () => {
  const NORMAL = [0, 0], MADE = [22, 1], ASSEMBLY = [0, 4];
  const conventions = (first: number[], second: number[], sameName: boolean) => {
    const bytes = build(0xfffffff1, 0x1000n);
    [[32, first], [40, second]].forEach(([at, traits]) => bytes.set(traits as number[], TABLE + 96 + (at as number) + 40));
    if (sameName) new DataView(bytes.buffer).setInt32(TABLE + 96 + 40 + 4, 0, true);
    return read(bytes).conventions;
  };
  expect(conventions(NORMAL, NORMAL, false)).toEqual(["goStack", "goStack"]); // Go 1.16
  expect(conventions(MADE, ASSEMBLY, false)).toEqual(["goRegisters", "goStack"]);
  expect(conventions(MADE, ASSEMBLY, true)).toEqual(["goRegisters", "goStack"]);
  expect(conventions(MADE, NORMAL, true)).toEqual(["goStack", "goRegisters"]);
});

test("C code in the table does not have the convention of Go", () => {
  const bytes = build(0xfffffff1, 0x1000n);
  new DataView(bytes.buffer).setUint32(TABLE + 96 + 40 + 16, 0, true); // it does not say how its stack changes
  expect(read(bytes)).toEqual({ ...FOUND, conventions: ["goStack"] });
});

test("another version or a damaged table gives a problem, and never throws", () => {
  expect(read(build(0xca019633, 0n))).toEqual({ functions: [], conventions: [], problems: ["gander does not know this version"] });
  const good = build(0xfffffff1, 0x1000n);
  for (let at = TABLE; at < TABLE + 0xc0; at++) for (const value of [0, 0x7f, 0xff]) expect(() => read(good.with(at, value))).not.toThrow();
});
