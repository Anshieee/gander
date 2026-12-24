// PROTOTYPE. The same C shim, called natively and as WebAssembly.
import { dlopen, ptr } from "bun:ffi";
import type { Code } from "./code.ts";

export const RECORD = 32;
const TEXT_SIZE = 1 << 24;
/** Records and text are views of reused memory: read them before the next call. */
export interface Decoded { count: number; records: DataView; text: () => string }
export type Decode = (code: Code, detail: boolean, text: boolean) => Decoded;

export const CHUNK = 64 * 1024;
const until = (bytes: Uint8Array) => new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));

export function openNative(): Decode {
  const lib = dlopen(`${import.meta.dir}/build/shim.dylib`, {
    shim_decode: { args: ["i32", "i32", "ptr", "u32", "u64", "ptr", "u32", "ptr", "u32"], returns: "u32" },
  });
  const records = new Uint8Array(CHUNK * RECORD), text = new Uint8Array(TEXT_SIZE);
  return (code, detail, withText) => {
    const count = lib.symbols.shim_decode(+code.arm64, +detail, ptr(code.bytes), code.bytes.length, code.address, ptr(records), CHUNK, withText ? ptr(text) : null, TEXT_SIZE);
    return { count, records: new DataView(records.buffer), text: () => until(text) };
  };
}

export async function openWasm(): Promise<Decode> {
  const module = await WebAssembly.compile(await Bun.file(`${import.meta.dir}/build/shim.wasm`).arrayBuffer());
  const imports: WebAssembly.Imports = {};
  for (const { module: from, name } of WebAssembly.Module.imports(module)) (imports[from] ??= {} as WebAssembly.ModuleImports)[name] = (() => 0) as never;
  const { exports } = await WebAssembly.instantiate(module, imports);
  const { memory, malloc, shim_decode, _initialize } = exports as unknown as { memory: WebAssembly.Memory; malloc(n: number): number; shim_decode(...a: (number | bigint)[]): number; _initialize?(): void };
  _initialize?.();
  const input = malloc(CHUNK), records = malloc(CHUNK * RECORD), text = malloc(TEXT_SIZE);
  return (code, detail, withText) => {
    new Uint8Array(memory.buffer).set(code.bytes, input);
    const count = shim_decode(+code.arm64, +detail, input, code.bytes.length, code.address, records, CHUNK, withText ? text : 0, TEXT_SIZE);
    return { count, records: new DataView(memory.buffer, records, CHUNK * RECORD), text: () => until(new Uint8Array(memory.buffer, text, TEXT_SIZE)) };
  };
}

/**
 * Splits code into chunks. An x86 instruction may cross the end of a chunk, so the
 * next chunk starts where the last complete instruction ended.
 */
export function* decodeAll(decode: Decode, code: Code, detail: boolean, text: boolean): Generator<Decoded & { start: number }> {
  for (let start = 0; start < code.bytes.length;) {
    const end = Math.min(start + CHUNK, code.bytes.length);
    const result = decode({ ...code, bytes: code.bytes.subarray(start, end), address: code.address + BigInt(start) }, detail, text);
    let { count } = result;
    let next = end;
    if (end < code.bytes.length) {
      while (count && result.records.getUint32((count - 1) * RECORD, true) > end - start - 16) count--;
      if (count < result.count) next = start + result.records.getUint32(count * RECORD, true);
    }
    yield { ...result, count, start };
    start = next;
  }
}
