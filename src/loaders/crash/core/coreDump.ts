import { ElfFile } from "../../elf/elfFile.ts";
import { readHeader } from "../../elf/header.ts";
import { readLoadedFile } from "../../elf/loadedFile.ts";
import { readSegments, type Segment, SegmentType } from "../../elf/segments.ts";
import { type MappedFile, type Note, readMappedFiles, readNotes, readSignal, readThreads, type Signal } from "./coreNotes.ts";

const CORE_FILE = 4;
const X86_64 = 62;
const PAGE = 0x1000;
const Kind = { files: 0x46494c45, signal: 0x53494749 } as const;

/** A file that was in the memory of the process. */
export interface CoreModule {
  path: string;
  /** Where its first byte was. */
  start: bigint;
  end: bigint;
  buildId: string | null;
}

/** The registers have the numbers of DWARF. 16 is the address of the instruction. */
export interface CoreThread {
  id: number;
  registers: readonly bigint[];
  flags: bigint;
  /** xmm0 to xmm15. Empty when the dump does not have them. */
  vectors: readonly Uint8Array[];
}

/** A part of the memory of the process. The dump can leave out its bytes, or a part of them. */
export interface CoreRegion {
  start: bigint;
  end: bigint;
  isCode: boolean;
  /** The file that the system put there, and where the region starts in it. null: it had no file. */
  file: { path: string; offset: bigint } | null;
}

/** What the system wrote about a process that crashed. */
export class CoreDump {
  private constructor(
    private readonly bytes: Uint8Array,
    private readonly segments: readonly Segment[],
    /** The first one is the one that crashed. */
    readonly threads: readonly CoreThread[],
    readonly signal: Signal | null,
    readonly modules: readonly CoreModule[],
    readonly regions: readonly CoreRegion[],
  ) {}

  static isCore(bytes: Uint8Array): boolean {
    return bytes.length > 20 && Buffer.from(bytes.buffer, bytes.byteOffset, 4).equals(Buffer.from("\x7fELF")) && bytes[4] === 2 && bytes[16] === CORE_FILE;
  }

  static read(bytes: Uint8Array): CoreDump | { problem: string } {
    const file = new ElfFile(bytes);
    const header = readHeader(file);
    if (header?.machine !== X86_64) return { problem: "only core dumps of x86-64 are supported" };
    const segments = readSegments(file, header);
    const notes = segments.filter(({ type }) => type === SegmentType.note).flatMap((segment) => readNotes(file, segment));
    const system = notes.find(({ owner }) => /^(Free|Net|Open)BSD/.test(owner))?.owner.match(/^\w+/)![0];
    if (system) return { problem: `the core dump is from ${system}, and only those of Linux are supported` };
    const of = (kind: number) => notes.filter(({ type }) => type === kind);
    const threads = readThreads(notes);
    if (threads.length === 0) return { problem: "the core dump has no threads" };
    const all = segments.filter(({ type }) => type === SegmentType.load);
    const memory = all.filter(({ fileSize }) => fileSize > 0n);
    const mapped = of(Kind.files).flatMap((note: Note) => readMappedFiles(note));
    const regions = all.map((segment) => regionOf(segment, mapped));
    const dump = new CoreDump(bytes, memory, threads, of(Kind.signal).map(readSignal)[0] ?? null, [], regions);
    return new CoreDump(bytes, memory, threads, dump.signal, joinModules(mapped).map((module) => ({ ...module, buildId: readLoadedFile(dump.read(module.start, PAGE))?.buildId ?? null })), regions);
  }

  /** The bytes at an address, up to the end of the memory that the dump has together. */
  read(at: bigint, size: number): Uint8Array {
    const segment = this.segments.find(({ address, fileSize }) => at >= address && at < address + fileSize);
    if (!segment) return new Uint8Array();
    const start = Number(segment.offset + at - segment.address);
    return this.bytes.subarray(start, Math.min(start + size, Number(segment.offset + segment.fileSize)));
  }

  moduleAt(at: bigint): CoreModule | null {
    return this.modules.find(({ start, end }) => at >= start && at < end) ?? null;
  }
}

function regionOf({ address, memorySize, flags }: Segment, mapped: readonly MappedFile[]): CoreRegion {
  const part = mapped.find(({ start, end }) => address >= start && address < end);
  return { start: address, end: address + memorySize, isCode: (flags & 1) !== 0, file: part ? { path: part.path, offset: part.offset + address - part.start } : null };
}

/** The system lists each part of a file. The parts are one after the other, and the first one is the start of the file. */
function joinModules(mapped: readonly MappedFile[]): Omit<CoreModule, "buildId">[] {
  const modules: Omit<CoreModule, "buildId">[] = [];
  for (const { path, start, end, offset } of mapped) {
    const last = modules.at(-1);
    if (offset !== 0n && last?.path === path) last.end = end;
    else modules.push({ path, start, end });
  }
  return modules;
}
