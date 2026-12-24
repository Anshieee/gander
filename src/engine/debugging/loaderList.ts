import type { Target } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { integerOf } from "../run/integers.ts";

/** A library in the memory of a process. `start`: what the loader added to the addresses of its file. */
export interface LoadedLibrary { path: string; start: bigint }

const ENTRY_SIZE = 16;
/** The entry of the dynamic table with the address of `r_debug`. */
const DEBUG = 21n;
/** Where `r_debug` has the first library. */
const FIRST = 8n;
/** The start of a `link_map`: the place of the library, its name, its dynamic table, and the next one. */
const LINK_SIZE = 32;
const PAGE = 0x1000n;
const MAX_PATH = 4096;
/** A damaged list could go on forever. */
const MAX_LIBRARIES = 10_000;

/**
 * The list that the loader of the system keeps in the memory of a process for debuggers. gdbserver reads this same list
 * for `libraries-svr4`. It is empty until the loader has written it. `dynamicTable`: the one of the program.
 */
export async function readLoaderList(target: Target, dynamicTable: Address): Promise<LoadedLibrary[]> {
  const debug = await findDebug(target, dynamicTable);
  const libraries: LoadedLibrary[] = [];
  let next = debug === 0n ? 0n : await readPointer(target, debug + FIRST);
  for (let count = 0; next !== 0n && count < MAX_LIBRARIES; count++) {
    const link = await target.read(address(next), LINK_SIZE);
    if (!link) break;
    const [start, name] = [integerOf(link), integerOf(link.subarray(8))];
    if (count > 0) libraries.push({ path: await readText(target, name), start }); // the first one is the program
    next = integerOf(link.subarray(24));
  }
  return libraries.filter(({ path }) => path !== "");
}

/** 0: there is none yet. */
async function findDebug(target: Target, dynamicTable: Address): Promise<bigint> {
  for (let at: bigint = dynamicTable; ; at += BigInt(ENTRY_SIZE)) {
    const entry = await target.read(address(at), ENTRY_SIZE);
    if (!entry || integerOf(entry) === 0n) return 0n;
    if (integerOf(entry) === DEBUG) return integerOf(entry.subarray(8));
  }
}

async function readPointer(target: Target, at: bigint): Promise<bigint> {
  const bytes = await target.read(address(at), 8);
  return bytes ? integerOf(bytes) : 0n;
}

/** The text can be at the end of the memory, so each read stays in its page. */
async function readText(target: Target, from: bigint): Promise<string> {
  const pieces: Uint8Array[] = [];
  for (let at = from; at < from + BigInt(MAX_PATH);) {
    const size = Number(PAGE - (at % PAGE));
    const bytes = await target.read(address(at), size);
    if (!bytes) break;
    const end = bytes.indexOf(0);
    pieces.push(end < 0 ? bytes : bytes.subarray(0, end));
    if (end >= 0) break;
    at += BigInt(size);
  }
  return Buffer.concat(pieces).toString();
}
