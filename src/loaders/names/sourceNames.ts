import { readFileSync } from "node:fs";
import { join } from "node:path";

/** What `demangler/demangle.cpp` exports. */
interface Demangler {
  memory: WebAssembly.Memory;
  malloc(size: number): number;
  free(at: number): void;
  read_names(at: number, size: number): number;
  answer_size(): number;
}

/** How many names to read together. The memory of the module never gets smaller. */
const BATCH = 20_000;
/** Only these can be names of C++ or Rust, so most files of C never load the module. */
const ENCODED = /^_[ZR]/;

let demangler: Demangler | null = null;

/** Adds the name in the source to things that have the one of a symbol: `Shape::area` for `_ZNK5Shape4areaEv`. It has no parameters, as in the debug information. */
export function withSourceNames<Named extends { name: string }>(things: readonly Named[]): (Named & { sourceName: string })[] {
  const encoded = [...new Set(things.flatMap(({ name }) => (ENCODED.test(name) ? [name] : [])))];
  const found = new Map<string, string>();
  for (let start = 0; start < encoded.length; start += BATCH) {
    const batch = encoded.slice(start, start + BATCH);
    for (const [index, text] of read(batch).entries()) if (text !== "") found.set(batch[index]!, text);
  }
  return things.map((thing) => ({ ...thing, sourceName: found.get(thing.name) ?? thing.name }));
}

/**
 * An empty answer: the name is not one of C++ or Rust. A name can be made to need more stack or memory than there is.
 * Then the module stops, so a new one reads each half, until only that name is left without an answer.
 */
function read(names: readonly string[]): string[] {
  try {
    return readTogether(names);
  } catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError || error instanceof RangeError)) throw error;
    demangler = null;
    if (names.length === 1) return [""];
    const half = names.length >> 1;
    return [...read(names.slice(0, half)), ...read(names.slice(half))];
  }
}

function readTogether(names: readonly string[]): string[] {
  const { memory, malloc, free, read_names, answer_size } = (demangler ??= load());
  const bytes = Buffer.from(`${names.join("\0")}\0`);
  const at = malloc(bytes.length);
  if (at === 0) throw new RangeError("no memory");
  new Uint8Array(memory.buffer).set(bytes, at);
  const answer = read_names(at, bytes.length);
  free(at);
  return Buffer.from(memory.buffer, answer, answer_size()).toString().split("\0").slice(0, -1);
}

function load(): Demangler {
  const module = new WebAssembly.Module(readFileSync(join(import.meta.dir, "demangler/demangler.wasm")));
  // The C++ library asks for functions to write files. It only uses them to report its own bugs.
  const imports: WebAssembly.Imports = {};
  for (const { module: from, name } of WebAssembly.Module.imports(module)) ((imports[from] ??= {}) as Record<string, () => number>)[name] = () => 0;
  const { exports } = new WebAssembly.Instance(module, imports);
  (exports._initialize as (() => void) | undefined)?.();
  return exports as unknown as Demangler;
}
