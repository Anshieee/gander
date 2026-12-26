import { basename } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import type { HeapCode, HeapFunctionKind } from "../../debugger/index.ts";
import type { CoreModule, ImageSymbol } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { functionsNamed } from "../emulation/hooks.ts";
import { choicesOf } from "../choicesOf.ts";
import type { OpenImage } from "../openImage.ts";
import type { ProcessPlaces } from "../run/processPlaces.ts";
import { MEMORY_FUNCTIONS } from "./memoryFunctions.ts";

/** The functions of C that give memory and take it back. Others, such as `strdup` and `operator new`, call these. */
const FUNCTIONS: Record<string, HeapFunctionKind> = {
  malloc: "malloc", valloc: "malloc", calloc: "calloc", realloc: "realloc", memalign: "alignedAlloc", aligned_alloc: "alignedAlloc",
  posix_memalign: "posixMemalign", free: "free", malloc_usable_size: "usableSize", malloc_trim: "other", mallopt: "other",
  // What glibc runs at the end of a thread to give back its memory, without `free`. Most libraries do not have these names, and static programs do.
  _int_free: "other", tcache_thread_shutdown: "other", __malloc_arena_thread_freeres: "other", arena_thread_freeres: "other", __libc_thread_freeres: "other",
};

/** Public names of the source file of `malloc`. */
const OF_HEAP = /^_*(?:libc_|default_)?(?:malloc|morecore|mallinfo|mallopt|c?free|calloc|realloc|memalign|p?valloc|aligned_alloc|posix_memalign)(?:2|_\w+)?$/;
/** How far from a function of a library its helpers can be. In glibc they are up to 14 KB before `malloc`. */
const MAX_DISTANCE = 0x8000n;
/** What loads the libraries with glibc. It has its own `strlen` and others, without names, that read too far. The one of musl is libc itself. */
const LOADER = /^ld(?:-linux[^/]*|-[\d.]+)?\.so[.\d]*$/;

/**
 * The heap of the program and those of its libraries, because each one can have its own `malloc`, and the functions that use memory, such as `memcpy`. `getLibrary`: gets a file that is not on this computer.
 * null: there is no `malloc` with a name.
 */
export async function findHeapCode(open: OpenImage, path: string, libraries: readonly CoreModule[], places: ProcessPlaces, getLibrary: (name: string) => Promise<unknown>): Promise<HeapCode | null> {
  const functions: HeapCode["functions"][number][] = [];
  const own: HeapCode["own"][number][] = [];
  const program = places.fileIn(path);
  if (program) {
    const move = (at: Address) => address(at + program.distance);
    const decoder = await openDecoder();
    const resolvers = new Set(open.image.choices.map(({ resolver }) => resolver));
    for (const [at, { name }] of functionsNamed(open, Object.keys(FUNCTIONS))) functions.push({ kind: FUNCTIONS[name]!, at: move(at) });
    // One of a program that uses a library is not of C, and can do something else.
    const isStatic = open.image.imports.length === 0;
    for (const [at, { name }] of functionsNamed(open, isStatic ? MEMORY_FUNCTIONS.keys() : [])) {
      for (const start of resolvers.has(at) ? choicesOf(decoder, open.memory, at) : [at]) functions.push({ ...MEMORY_FUNCTIONS.get(name)!, at: move(start) });
    }
  }
  for (const module of libraries) {
    if (LOADER.test(basename(module.path))) own.push({ start: address(module.start), end: address(module.end) });
    if (!places.files.of(module)) await getLibrary(basename(module.path));
    const file = places.files.of(module);
    if (!file) continue;
    const move = (at: Address) => address(module.start - file.start + at);
    for (const [name, kind] of Object.entries(FUNCTIONS)) {
      const symbol = file.functionNamed(name);
      if (symbol?.kind !== "function") continue;
      functions.push({ kind, at: move(symbol.address) });
      const { start, end } = helpersAround(symbol.address, file.symbols);
      own.push({ start: move(start), end: move(end) });
    }
    for (const symbol of file.symbols) {
      const use = MEMORY_FUNCTIONS.get(symbol.name);
      if (!use || symbol.address === 0n || (symbol.kind !== "function" && symbol.kind !== "resolver")) continue;
      for (const start of file.startsOf(symbol)) functions.push({ ...use, at: move(start) });
    }
  }
  return functions.some(({ kind }) => kind === "malloc") ? { functions: [...new Map(functions.map((each) => [each.at, each])).values()], own } : null; // a function can have many names
}

/** The linker puts the functions of one source file together, so the ones without a public name around `malloc` are its helpers. They end at the next public function that is not of the heap. */
function helpersAround(at: Address, symbols: readonly ImageSymbol[]): { start: Address; end: Address } {
  let [start, end] = [at > MAX_DISTANCE ? at - MAX_DISTANCE : 0n, at + MAX_DISTANCE];
  for (const { address: other, size, name, kind, table } of symbols) {
    if (table !== "dynamic" || kind === "data" || OF_HEAP.test(name)) continue;
    if (other > at && other < end) end = other;
    if (other < at && other + size > start) start = other + size;
  }
  return { start: address(start), end: address(end) };
}
