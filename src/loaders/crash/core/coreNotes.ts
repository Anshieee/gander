import type { ElfFile } from "../../elf/elfFile.ts";
import type { Segment } from "../../elf/segments.ts";
import type { CoreThread } from "./coreDump.ts";

/** `owner`: who decided what the types mean, such as CORE or FreeBSD. */
export interface Note { owner: string; type: number; view: DataView }

/** `address`: what the instruction used. null: the signal has none, such as the one of `abort`. */
export interface Signal { number: number; code: number; address: bigint | null }

export interface MappedFile { path: string; start: bigint; end: bigint; /** Where the part starts in the file. */ offset: bigint }

const align = (size: number) => (size + 3) & ~3;

export function readNotes(file: ElfFile, segment: Segment): Note[] {
  const { offset, size } = file.clip(segment.offset, segment.fileSize);
  const { bytes } = file;
  const all = new DataView(bytes.buffer, bytes.byteOffset + Number(offset), Number(size));
  const notes: Note[] = [];
  for (let at = 0; at + 12 <= all.byteLength;) {
    const nameSize = all.getUint32(at, true);
    const start = at + 12 + align(nameSize);
    const length = all.getUint32(at + 4, true);
    if (start + length > all.byteLength) break;
    const owner = new TextDecoder().decode(new Uint8Array(all.buffer, all.byteOffset + at + 12, nameSize)).replace(/\0.*$/s, "");
    notes.push({ owner, type: all.getUint32(at + 8, true), view: new DataView(all.buffer, all.byteOffset + start, length) });
    at = start + align(length);
  }
  return notes;
}

const SIGNAL = 12;
const THREAD_ID = 32;
const REGISTERS = 112;
/** Where the kernel puts each register, in the order of the numbers of DWARF: rax, rdx, rcx, rbx, rsi, rdi, rbp, rsp, r8 to r15, and rip. */
const PLACES = [10, 12, 11, 5, 13, 14, 4, 19, 9, 8, 7, 6, 3, 2, 1, 0, 16];

const FLAGS = 18;
const REGISTER_COUNT = 27;
const VECTORS = 160;
const VECTOR_SIZE = 16;
const Kind = { registers: 1, vectors: 2 } as const;

/** The notes of a thread are together, and the one with its registers is the first. It leaves out one that is not whole. */
export function readThreads(notes: readonly Note[]): CoreThread[] {
  const threads: CoreThread[] = [];
  for (const { type, view } of notes) {
    if (type === Kind.registers && view.byteLength >= REGISTERS + REGISTER_COUNT * 8) {
      const register = (place: number) => view.getBigUint64(REGISTERS + place * 8, true);
      threads.push({ id: view.getInt32(THREAD_ID, true), registers: PLACES.map(register), flags: register(FLAGS), vectors: [] });
    }
    const last = threads.at(-1);
    if (type === Kind.vectors && last && view.byteLength >= VECTORS + 16 * VECTOR_SIZE) {
      last.vectors = Array.from({ length: 16 }, (_, i) => new Uint8Array(view.buffer, view.byteOffset + VECTORS + i * VECTOR_SIZE, VECTOR_SIZE));
    }
  }
  return threads;
}

/** The signal that a thread got, for a dump without the note that says more. */
export function readThreadSignal({ view }: Note): Signal | null {
  const number = view.byteLength < THREAD_ID ? 0 : view.getInt16(SIGNAL, true);
  return number === 0 ? null : { number, code: 0, address: null };
}

/** The name of the program, which the system cuts to 15 letters. */
export function readProgramName({ view }: Note): string {
  return view.byteLength < 56 ? "" : new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + 40, 16)).replace(/\0.*$/s, "");
}

/** The signals that say which memory: SIGILL, SIGTRAP, SIGBUS, SIGFPE and SIGSEGV. */
const HAVE_ADDRESS = new Set([4, 5, 7, 8, 11]);

export function readSignal({ view }: Note): Signal | null {
  if (view.byteLength < 24) return null;
  const number = view.getInt32(0, true);
  const code = view.getInt32(8, true);
  // A code of a program or of the kernel in general has no address.
  return { number, code, address: HAVE_ADDRESS.has(number) && code > 0 && code < 0x80 ? view.getBigUint64(16, true) : null };
}

export function readMappedFiles({ view }: Note): MappedFile[] {
  if (view.byteLength < 16) return [];
  const count = Number(view.getBigUint64(0, true));
  const page = view.getBigUint64(8, true);
  const names = 16 + count * 24;
  if (names > view.byteLength) return [];
  const paths = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + names, view.byteLength - names)).split("\0");
  return Array.from({ length: count }, (_, i) => {
    const number = (field: number) => view.getBigUint64(16 + i * 24 + field * 8, true);
    return { path: paths[i] ?? "", start: number(0), end: number(1), offset: number(2) * page };
  });
}
