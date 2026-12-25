import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";

/** Arrays of numbers in a file, as they are in memory. */
const MAGIC = "gander arrays 1\n";
/** All the arrays start at a multiple of this, which the ones with 64 bits need. */
const ALIGNMENT = 8;
/** The magic, and then the sizes of the header and of the whole file. */
const PREFIX_SIZE = 32;

/** `sizes`: how many bytes each array has, in the order of the file. */
interface Header { version: number | string; sizes: Record<string, number> }

const align = (size: number) => Math.ceil(size / ALIGNMENT) * ALIGNMENT;

/** null: there is no whole file of this version. */
export function readFlatFile<Name extends string>(path: string, version: Header["version"]): Record<Name, Uint8Array<ArrayBuffer>> | null {
  // The system reads only the pages that something uses, so a file of any size opens at once.
  return existsSync(path) ? unpackArrays(Bun.mmap(path, { shared: false }), version) : null;
}

/** The arrays in what `packArrays` made, in the same memory. null: it is not complete, or of another version. */
export function unpackArrays<Name extends string>(bytes: Uint8Array<ArrayBuffer>, version: Header["version"]): Record<Name, Uint8Array<ArrayBuffer>> | null {
  if (bytes.length < PREFIX_SIZE || new TextDecoder().decode(bytes.subarray(0, MAGIC.length)) !== MAGIC) return null;
  const prefix = new DataView(bytes.buffer, bytes.byteOffset, PREFIX_SIZE);
  if (prefix.getFloat64(24, true) !== bytes.length) return null;
  const headerSize = prefix.getUint32(16, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(PREFIX_SIZE, PREFIX_SIZE + headerSize))) as Header;
  if (header.version !== version) return null;

  let at = align(PREFIX_SIZE + headerSize);
  return Object.fromEntries(Object.entries(header.sizes).map(([name, size]) => {
    const part = bytes.subarray(at, at + size);
    at = align(at + part.length);
    return [name, part];
  })) as Record<Name, Uint8Array<ArrayBuffer>>;
}

export function packArrays<Arrays extends Record<keyof Arrays, ArrayBufferView>>(version: Header["version"], arrays: Arrays): Blob {
  const parts = Object.entries<ArrayBufferView>(arrays);
  const sizes = Object.fromEntries(parts.map(([name, { byteLength }]) => [name, byteLength]));
  const header = new TextEncoder().encode(JSON.stringify({ version, sizes } satisfies Header));
  const start = align(PREFIX_SIZE + header.length);
  const head = new Uint8Array(start);
  const prefix = new DataView(head.buffer);
  head.set(new TextEncoder().encode(MAGIC));
  prefix.setUint32(16, header.length, true);
  prefix.setFloat64(24, parts.reduce((at, [, { byteLength }]) => align(at + byteLength), start), true);
  head.set(header, PREFIX_SIZE);
  return new Blob([head, ...parts.flatMap(([, part]) => [part as ArrayBufferView<ArrayBuffer>, new Uint8Array(align(part.byteLength) - part.byteLength)])]);
}

export async function writeFlatFile<Arrays extends Record<keyof Arrays, ArrayBufferView>>(path: string, version: Header["version"], arrays: Arrays): Promise<void> {
  // Another gander can have the same file open, so it changes in one step.
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}`;
  try {
    await Bun.write(temporary, packArrays(version, arrays));
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
