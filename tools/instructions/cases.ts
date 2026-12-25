/** The numbers with which each instruction runs, on a real processor and in the emulator. They depend only on its bytes. */
import { readFileSync } from "node:fs";

import { address } from "../../src/shared/index.ts";

export const LIST = `${import.meta.dir}/instructions.txt`;
export const DATA = address(0x10000000n);
export const DATA_SIZE = 0x2000;
export const CODE = address(0x20000000n);
export const CODE_SIZE = 48;
export const RUNS = 2;
/** In the order of their numbers in an instruction, which is also the one in `Case.registers`. */
export const REGISTERS = "rax rcx rdx rbx rsp rbp rsi rdi r8 r9 r10 r11 r12 r13 r14 r15".split(" ");
/** The flags that a result shows: OF, DF, SF, ZF, PF and CF. The descriptions of Ghidra do not have AF, which only the decimal instructions of 32 bits read. */
export const FLAGS = 0xcc5n;
/** Each one is 16 bytes: first the low half of the 16 registers of AVX, and then the high one. */
export const VECTORS = 32;

export interface Listed {
  bytes: Uint8Array;
  /** The register that has the address of the operand in memory, or `-`. */
  base: string;
  /** What the real processor gave in each run. A dash: nobody has asked it yet. */
  results: string[];
  text: string;
}

export interface Case {
  code: Uint8Array;
  registers: bigint[];
  flags: bigint;
  vectors: Uint8Array;
}

export function readList(): Listed[] {
  return readFileSync(LIST, "utf8").trimEnd().split("\n").map((line) => {
    const [bytes, base, results, text] = line.split("\t") as [string, string, string, string];
    return { bytes: Buffer.from(bytes, "hex"), base, results: results.split(" "), text };
  });
}

/** splitmix64, because the same numbers must come each time. */
class Numbers {
  constructor(private state: bigint) {}

  next(): bigint {
    this.state = BigInt.asUintN(64, this.state + 0x9e3779b97f4a7c15n);
    let mixed = this.state;
    mixed = BigInt.asUintN(64, (mixed ^ (mixed >> 30n)) * 0xbf58476d1ce4e5b9n);
    mixed = BigInt.asUintN(64, (mixed ^ (mixed >> 27n)) * 0x94d049bb133111ebn);
    return mixed ^ (mixed >> 31n);
  }

  below(end: number): number {
    return Number(this.next() % BigInt(end));
  }

  pick<T>(from: readonly T[]): T {
    return from[this.below(from.length)]!;
  }

  integer(): bigint {
    const small = this.next() >> 56n;
    return this.pick([this.pick(EDGES), this.next(), this.next() >> 32n, small, BigInt.asUintN(64, -small)]);
  }

  /** 8 bytes that are an integer, one or two numbers with a point, or text. */
  bytes(): Uint8Array {
    const bytes = Buffer.alloc(8);
    const point = () => (this.below(2) === 0 ? this.pick(POINTS) : (this.below(2_000_000) - 1_000_000) / 1024);
    switch (this.below(4)) {
      case 0: bytes.writeBigUInt64LE(this.integer()); break;
      case 1: bytes.writeDoubleLE(point()); break;
      case 2: [0, 4].forEach((at) => bytes.writeFloatLE(point(), at)); break;
      default: bytes.forEach((_, i) => { bytes[i] = 0x20 + this.below(0x5f); });
    }
    return bytes;
  }
}

const EDGES = [0n, 1n, 2n, 0x7fn, 0x80n, 0xffn, 0x7fffn, 0x8000n, 0xffffn, 0x7fffffffn, 0x80000000n, 0xffffffffn, 0x100000000n, 0x7fffffffffffffffn, 0x8000000000000000n, 0xffffffffffffffffn];
const POINTS = [0, -0, 1, -1.5, 2.5, 1e10, -1e-10, 123456789.75, Infinity, NaN, -3, 0.1];
const FLAG_VALUES = [0n, 0x8d5n, 0x1n, 0x40n, 0x81n, 0x800n];

export function makeData(): Uint8Array {
  const numbers = new Numbers(0n);
  return Buffer.concat(Array.from({ length: DATA_SIZE / 8 }, () => numbers.bytes()));
}

export function makeCase({ bytes, base, text }: Listed, run: number): Case {
  const numbers = new Numbers(BigInt(`0x${Buffer.from(bytes).toString("hex")}`) * BigInt(RUNS) + BigInt(run));
  const registers = REGISTERS.map(() => numbers.integer());
  const set = (name: string, value: bigint) => { registers[REGISTERS.indexOf(name)] = value; };
  const middle = DATA + BigInt(DATA_SIZE / 2);
  set("rsp", DATA + 0x400n);
  if (base !== "-") set(base, middle);
  if (/^rep|\b(movs|stos|cmps|scas|lods)[bwdq]? .*\[/.test(text)) {
    set("rsi", middle + BigInt(numbers.below(64)));
    set("rdi", middle + 0x200n + BigInt(numbers.below(64)));
    set("rcx", BigInt(numbers.below(20)));
  }
  if (/^i?div/.test(text)) set("rdx", 0n);
  let code = bytes;
  if (/^f[a-z]/.test(text)) {
    // fninit, five numbers in, the instruction, and the first three out, because the result is in no register that a debugger shows.
    set("r8", DATA + 0x800n + 8n * BigInt(numbers.below(64)));
    const each = (count: number, one: (i: number) => number[]) => Array.from({ length: count }, (_, i) => one(i)).flat();
    code = Uint8Array.of(0xdb, 0xe3, ...each(5, (i) => [0x41, 0xdd, 0x40, 8 * i]), ...bytes, ...each(3, (i) => [0x41, 0xdb, 0x78, 0x40 + 16 * i]));
  }
  return { code, registers, flags: numbers.pick(FLAG_VALUES) | 2n, vectors: Buffer.concat(Array.from({ length: 2 * VECTORS }, () => numbers.bytes())) };
}

/** FNV-1a over numbers of 8 bytes. `run.c` does the same. */
export function hash(...parts: Uint8Array[]): string {
  const numbers = new BigUint64Array(new Uint8Array(Buffer.concat(parts)).buffer);
  let result = 0xcbf29ce484222325n;
  for (const number of numbers) result = BigInt.asUintN(64, (result ^ number) * 0x100000001b3n);
  return result.toString(16).padStart(16, "0");
}
