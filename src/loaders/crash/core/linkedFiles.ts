import { readLoadedFile } from "../../elf/loadedFile.ts";
import type { MappedFile } from "./coreNotes.ts";

/** What the kernel tells to a program when it starts: the addresses of its program headers, of the dynamic linker, of its path, and of the library of the kernel, which is no file. */
const Start = { programHeaders: 3n, linker: 7n, path: 31n, kernelLibrary: 33n } as const;
/** The entry of the dynamic list with the address of what a debugger needs. */
const DEBUG = 21n;
/** Where r_debug has the first file, and what each link_map has. */
const FIRST_FILE = 8n;
const Link = { name: 8n, dynamic: 16n, next: 24n } as const;
const PAGE = 0x1000;

/** The memory of the dump. `starts`: those of its regions. */
interface Memory { read(at: bigint, size: number): Uint8Array; starts: readonly bigint[] }

/**
 * The parts of the files of a process, from the list that the dynamic linker has for debuggers.
 * Linux before 3.7 does not write them in the dump. `start`: the pairs of numbers of the note auxv. `name`: the one of the program, when `start` has no path.
 */
export function readLinkedFiles(start: DataView, name: string, memory: Memory): MappedFile[] {
  const given = new Map(Array.from({ length: Math.floor(start.byteLength / 16) }, (_, i) => [start.getBigUint64(i * 16, true), start.getBigUint64(i * 16 + 8, true)]));
  const headers = given.get(Start.programHeaders);
  const program = headers === undefined ? null : fileWith(headers, memory);
  if (!program) return [];
  const path = textAt(given.get(Start.path) ?? 0n, memory) || name;
  const files = partsOf(program, path, memory);
  for (const link of linksOf(program, memory)) {
    const dynamic = numberAt(link + Link.dynamic, memory);
    const at = dynamic === null ? null : fileWith(dynamic, memory, true);
    if (at === null || at === program || at === given.get(Start.kernelLibrary)) continue;
    files.push(...partsOf(at, textAt(numberAt(link + Link.name, memory) ?? 0n, memory), memory));
  }
  // The dynamic linker is only in its own list when a library needs it.
  const linker = given.get(Start.linker);
  const interpreter = loadedAt(program, memory)!.interpreter;
  if (linker && interpreter !== null && loadedAt(linker, memory) && !files.some(({ start }) => start === linker)) files.push(...partsOf(linker, textAt(program + interpreter, memory), memory));
  return files.sort((a, b) => (a.start < b.start ? -1 : 1));
}

/** The files in the list of the dynamic linker, without the program. `added`: the number that it added to the addresses of the file. `program`: where it starts. */
export function readLinkedNames(program: bigint, memory: Pick<Memory, "read">): { path: string; added: bigint }[] {
  return [...linksOf(program, memory)].slice(1).flatMap((link) => {
    const path = textAt(numberAt(link + Link.name, memory) ?? 0n, memory);
    return path === "" ? [] : [{ path, added: numberAt(link, memory) ?? 0n }];
  });
}

/** The address of each link_map. */
function linksOf(program: bigint, memory: Pick<Memory, "read">): Iterable<bigint> {
  const dynamic = loadedAt(program, memory)?.dynamic;
  if (!dynamic) return []; // a static program has no libraries
  const links = new Set<bigint>();
  for (let at = program + dynamic.from; at < program + dynamic.from + dynamic.size; at += 16n) {
    if (numberAt(at, memory) !== DEBUG) continue;
    let link = numberAt((numberAt(at + 8n, memory) ?? 0n) + FIRST_FILE, memory);
    for (; link && !links.has(link); link = numberAt(link + Link.next, memory)) links.add(link);
    break;
  }
  return links;
}

/** The start of the file that has an address. `isDynamic`: the address is the one of its dynamic list. */
function fileWith(address: bigint, memory: Memory, isDynamic = false): bigint | null {
  return memory.starts.findLast((start) => {
    const file = start <= address ? loadedAt(start, memory) : null;
    // The data of a small file can start with a copy of its header.
    return file !== null && (isDynamic ? start + (file.dynamic?.from ?? 0n) === address : address < start + file.size);
  }) ?? null;
}

function partsOf(start: bigint, path: string, memory: Memory): MappedFile[] {
  return loadedAt(start, memory)!.parts.map(({ from, to, offset }) => ({ path, start: start + from, end: start + to, offset }));
}

const loadedAt = (start: bigint, memory: Pick<Memory, "read">) => readLoadedFile(memory.read(start, PAGE));

function numberAt(at: bigint, memory: Pick<Memory, "read">): bigint | null {
  const bytes = memory.read(at, 8);
  return bytes.length < 8 ? null : new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true);
}

function textAt(at: bigint, memory: Pick<Memory, "read">): string {
  const bytes = memory.read(at, PAGE);
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
}
