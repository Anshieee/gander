import { type Address, address } from "../../shared/index.ts";
import type { CodeExtent } from "../image/codeExtent.ts";
import { findInFile, type Mapping } from "../image/mapping.ts";
import { BadData, Cursor } from "./cursor.ts";
import type { ElfFile } from "./elfFile.ts";
import type { UnwindEntry } from "./unwindTable.ts";

/** What the records of one compiler unit share. */
interface Shared {
  codeEncoding: number;
  exceptionEncoding: number;
  /** The code where a signal handler returns. */
  isSignalReturn: boolean;
}

export interface UnwindRecords {
  /** Where each piece of code starts. */
  starts: Address[];
  extents: CodeExtent[];
  /** Where the program continues when an exception passes through a function: `catch` blocks and cleanup. */
  landingPads: Address[];
}

/** Reads the records in .eh_frame that the table points to. */
export function readUnwindRecords(file: ElfFile, mappings: readonly Mapping[], entries: readonly UnwindEntry[]): UnwindRecords {
  const shared = new Map<number, Shared>();
  const starts: Address[] = [];
  const extents: CodeExtent[] = [];
  const pads = new Set<Address>();
  let failed = 0;
  for (const { start: first, record } of entries) {
    let start = first;
    try {
      const { size, exceptionTable: table, isSignalReturn } = readRecord(file, mappings, record, shared);
      // libc starts this record one byte before the code, because who reads the stack looks before each return address.
      const before = isSignalReturn ? 1n : 0n;
      start = address(first + before);
      extents.push({ start, size: size - before });
      if (table !== null) for (const pad of readPads(cursorAt(file, mappings, table), start)) pads.add(address(pad));
    } catch (error) {
      if (!(error instanceof BadData)) throw error;
      failed++;
    }
    starts.push(start);
  }
  if (failed > 0) file.report("unwind records", `${failed} of ${entries.length} records cannot be read`);
  return { starts, extents, landingPads: [...pads] };
}

function cursorAt(file: ElfFile, mappings: readonly Mapping[], at: bigint): Cursor {
  const found = findInFile(mappings, address(at));
  if (!found) throw new BadData();
  return new Cursor(file, Number(found.offset), at - found.offset);
}

/** Reads the record of one piece of code (an FDE). */
function readRecord(file: ElfFile, mappings: readonly Mapping[], record: Address, known: Map<number, Shared>): { size: bigint; exceptionTable: bigint | null; isSignalReturn: boolean } {
  const cursor = cursorAt(file, mappings, record);
  // A length of 0xffffffff means that 64 bits follow. No linker in use writes that.
  if (cursor.u32() === 0xffffffff) throw new BadData();
  const sharedOffset = cursor.offset;
  const sharedAt = sharedOffset - cursor.u32();
  if (sharedAt < 0) throw new BadData();
  let shared = known.get(sharedAt);
  if (!shared) known.set(sharedAt, shared = readShared(new Cursor(file, sharedAt, cursor.address - BigInt(cursor.offset))));
  cursor.value(shared.codeEncoding & 0x0f); // start of the code
  const size = cursor.value(shared.codeEncoding & 0x0f);
  cursor.uleb(); // size of the next part
  return { size, exceptionTable: cursor.pointer(shared.exceptionEncoding), isSignalReturn: shared.isSignalReturn };
}

/** Reads the part that several records share (a CIE). */
function readShared(cursor: Cursor): Shared {
  const shared = { codeEncoding: 0, exceptionEncoding: 0xff, isSignalReturn: false };
  cursor.skip(8); // length, and an ID that is 0
  cursor.skip(1); // version
  const features = cursor.text();
  cursor.uleb(); // alignment of code
  cursor.uleb(); // alignment of data, whose sign does not matter here
  cursor.uleb(); // register with the return address
  if (!features.startsWith("z")) return shared;
  cursor.uleb(); // size of the next part
  for (const feature of features.slice(1)) {
    if (feature === "R") shared.codeEncoding = cursor.u8();
    else if (feature === "L") shared.exceptionEncoding = cursor.u8();
    else if (feature === "P") cursor.value(cursor.u8() & 0x0f); // the function that handles exceptions
    else if (feature === "S") shared.isSignalReturn = true;
    else throw new BadData();
  }
  return shared;
}

/** Reads the calls that can throw, and where each one continues. Most languages use this format. */
function readPads(cursor: Cursor, start: Address): bigint[] {
  const base = cursor.pointer(cursor.u8()) ?? start;
  if (cursor.u8() !== 0xff) cursor.uleb(); // where the types of the exceptions are
  const encoding = cursor.u8() & 0x0f;
  const size = Number(cursor.uleb());
  const end = cursor.offset + size;
  const pads: bigint[] = [];
  while (cursor.offset < end) {
    cursor.value(encoding); // start of the calls
    cursor.value(encoding); // size
    const pad = cursor.value(encoding);
    cursor.uleb(); // what to do with the exception
    if (pad !== 0n) pads.push(BigInt.asUintN(64, base + pad));
  }
  return pads;
}
