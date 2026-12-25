import { type Address, address } from "../../shared/index.ts";
import type { Heap } from "./heap.ts";
import { integerBytes, integerOf } from "../run/integers.ts";
import { THREAD } from "./layout.ts";
import { BadAccess, partsOf, type ProgramMemory } from "./programMemory.ts";

export interface Tools { memory: ProgramMemory; heap: Heap; threadStart: Address | null }
/** Does what a function of libc does, and gives its result. The arguments are those of the registers. */
type Simulation = (tools: Tools, a: bigint, b: bigint, c: bigint) => Promise<bigint>;

const ended = (text: Uint8Array) => Buffer.concat([text, Uint8Array.of(0)]);
/** The error that Linux gives, ENOMEM. */
const NO_MEMORY = 12n;
const ok: Simulation = async () => 0n;

function compare(a: Uint8Array, b: Uint8Array): bigint {
  return BigInt(Buffer.compare(a, b));
}

async function copy({ memory }: Tools, to: bigint, from: bigint, size: bigint): Promise<bigint> {
  await memory.write(to, await memory.read(from, size));
  return to;
}

async function fill(memory: ProgramMemory, to: bigint, byte: number, size: bigint): Promise<void> {
  for (const [start, count] of partsOf(to, size)) await memory.write(start, new Uint8Array(count).fill(byte));
}

async function append(memory: ProgramMemory, to: bigint, from: bigint, limit?: bigint): Promise<bigint> {
  await memory.write(to + BigInt((await memory.readText(to)).length), ended(await memory.readText(from, limit)));
  return to;
}

async function allocateWith({ memory, heap }: Tools, bytes: Uint8Array): Promise<bigint> {
  const at = await heap.allocate(BigInt(bytes.length));
  if (at !== 0n) await memory.write(at, bytes);
  return at;
}

const SIMULATIONS: Record<string, Simulation> = {
  memcpy: copy,
  memmove: copy,
  mempcpy: async (tools, to, from, size) => (await copy(tools, to, from, size)) + size,
  memset: async ({ memory }, to, value, size) => { await fill(memory, to, Number(value & 0xffn), size); return to; },
  memcmp: async ({ memory }, a, b, size) => compare(await memory.read(a, size), await memory.read(b, size)),
  memchr: async ({ memory }, at, value, size) => found(at, (await memory.read(at, size)).indexOf(Number(value & 0xffn))),
  strlen: async ({ memory }, at) => BigInt((await memory.readText(at)).length),
  strnlen: async ({ memory }, at, limit) => BigInt((await memory.readText(at, limit)).length),
  strcmp: async ({ memory }, a, b) => compare(await memory.readText(a), await memory.readText(b)),
  strncmp: async ({ memory }, a, b, limit) => compare(await memory.readText(a, limit), await memory.readText(b, limit)),
  strcpy: async ({ memory }, to, from) => { await memory.write(to, ended(await memory.readText(from))); return to; },
  stpcpy: async ({ memory }, to, from) => {
    const text = await memory.readText(from);
    await memory.write(to, ended(text));
    return to + BigInt(text.length);
  },
  strncpy: async ({ memory }, to, from, size) => {
    const text = await memory.readText(from, size);
    await memory.write(to, text);
    await fill(memory, to + BigInt(text.length), 0, size - BigInt(text.length));
    return to;
  },
  strcat: ({ memory }, to, from) => append(memory, to, from),
  strncat: ({ memory }, to, from, limit) => append(memory, to, from, limit),
  strchr: async ({ memory }, at, value) => found(at, ended(await memory.readText(at)).indexOf(Number(value & 0xffn))),
  strrchr: async ({ memory }, at, value) => found(at, ended(await memory.readText(at)).lastIndexOf(Number(value & 0xffn))),
  strdup: async (tools, at) => allocateWith(tools, ended(await tools.memory.readText(at))),
  strndup: async (tools, at, limit) => allocateWith(tools, ended(await tools.memory.readText(at, limit))),
  malloc: ({ heap }, size) => heap.allocate(size),
  calloc: ({ heap }, count, size) => heap.allocate(count * size), // new memory has zeros
  memalign: ({ heap }, alignment, size) => heap.allocate(size, alignment),
  aligned_alloc: ({ heap }, alignment, size) => heap.allocate(size, alignment),
  posix_memalign: async ({ memory, heap }, to, alignment, size) => {
    const at = await heap.allocate(size, alignment);
    if (at === 0n) return NO_MEMORY;
    await memory.write(to, integerBytes(at));
    return 0n;
  },
  realloc: async (tools, old, size) => {
    if (old === 0n) return tools.heap.allocate(size);
    const before = tools.heap.sizeOf(old);
    if (before === null) throw new BadAccess("write", address(old));
    const at = await tools.heap.allocate(size);
    if (at === 0n) return 0n;
    await copy(tools, at, old, before < size ? before : size);
    await release(tools, old);
    return at;
  },
  free: async (tools, at) => { if (at !== 0n) await release(tools, at); return 0n; },
  // It gets where to find the number of the image, which is the only one here, and the offset in its variables.
  __tls_get_addr: async ({ memory, threadStart }, at) => (threadStart ?? THREAD) + integerOf(await memory.read(at + 8n, 8n)),
  // There is only one thread.
  pthread_mutex_lock: ok,
  pthread_mutex_unlock: ok,
  pthread_mutex_init: ok,
  pthread_mutex_destroy: ok,
};
const SAME: Record<string, string> = {
  bcmp: "memcmp", _Znwm: "malloc", _Znam: "malloc", _ZdlPv: "free", _ZdaPv: "free", _ZdlPvm: "free", _ZdaPvm: "free", // new and delete
};
/** The ones that check the size of the memory, which is the last argument, and stop the program when it is too small. */
const CHECKED: Record<string, string> = {
  __memcpy_chk: "memcpy", __memmove_chk: "memmove", __mempcpy_chk: "mempcpy", __memset_chk: "memset", __strncpy_chk: "strncpy",
};

async function release({ heap }: Tools, at: bigint): Promise<void> {
  if (!(await heap.free(address(at)))) throw new BadAccess("write", address(at));
}

const found = (at: bigint, index: number) => (index < 0 ? 0n : at + BigInt(index));

/** Does what a function of libc does, with the registers of its first four arguments. null: gander does not know what it does. */
export async function simulate(name: string, tools: Tools, [a, b, c, d]: readonly [bigint, bigint, bigint, bigint]): Promise<bigint | null> {
  const checked = lookUp(CHECKED, name);
  if (checked && c > d) return null;
  return lookUp(SIMULATIONS, checked ?? lookUp(SAME, name) ?? name)?.(tools, a, b, c) ?? null;
}

const lookUp = <T>(table: Record<string, T>, name: string): T | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);
