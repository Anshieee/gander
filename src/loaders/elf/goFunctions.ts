import { type Address, address } from "../../shared/index.ts";
import type { CallingConvention } from "../image/callingConvention.ts";
import { findInFile, type Mapping } from "../image/mapping.ts";
import type { EncodedSymbol } from "../image/symbol.ts";
import { type ElfRelocation, RELATIVE } from "./details.ts";
import type { ElfFile } from "./elfFile.ts";
import { findConventions, type GoFunction } from "./goConventions.ts";
import type { ElfSection } from "./sections.ts";

const PART = "table of Go functions";
const SECTION = /^(\.data\.rel\.ro)?\.gopclntab$/;

/**
 * Where each version of Go puts things. `names` and `functions`: the fields of the header that say where they are, or null
 * when they count from the header itself. `traits`: two bytes in the description of each function, with its kind and its
 * flags. null: it has none.
 */
interface Format { width: 4 | 8; textStart: number | null; names: number | null; functions: number | null; start: number; traits: number | null }
const FORMATS: Record<number, Format> = {
  0xfffffffb: { width: 8, textStart: null, names: null, functions: null, start: 16, traits: null }, // Go 1.2
  0xfffffffa: { width: 8, textStart: null, names: 24, functions: 56, start: 0, traits: 40 }, // Go 1.16, where the flags are always 0, and 1.17
  0xfffffff0: { width: 4, textStart: 24, names: 32, functions: 64, start: 0, traits: 36 }, // Go 1.18
  0xfffffff1: { width: 4, textStart: 24, names: 32, functions: 64, start: 0, traits: 40 }, // Go 1.20
};
/** After the name of a function: where the table says how its stack changes. 0: nowhere, because it is C code, and not Go. */
const STACK_CHANGES = 12;
const HEADER = 72;
/** In the description of the module, which starts with a pointer to this table: the address of the first function. */
const FIRST_FUNCTION = 160n;

export interface GoFunctions { symbols: EncodedSymbol[]; conventions: Map<Address, CallingConvention> }

/** The functions that a program of Go needs to write its stacks. `strip` cannot take them away. */
export function readGoFunctions(file: ElfFile, sections: readonly ElfSection[], mappings: readonly Mapping[], relocations: readonly ElfRelocation[]): GoFunctions {
  const nothing: GoFunctions = { symbols: [], conventions: new Map() };
  const section = sections.find(({ name }) => SECTION.test(name));
  if (!section) return nothing;
  const range = file.clip(section.offset, section.size);
  const { bytes } = file;
  const view = new DataView(bytes.buffer, bytes.byteOffset + Number(range.offset), Number(range.size));
  if (view.byteLength < HEADER) return nothing;
  const format = FORMATS[view.getUint32(0, true)];
  if (!format || view.getUint8(7) !== 8) {
    file.report(PART, "gander does not know this version");
    return nothing;
  }
  const { width } = format;
  const field = (at: number | null) => (at === null ? 0 : Number(view.getBigUint64(at, true)));
  const count = field(8);
  const table = field(format.functions) + format.start;
  const inside = Math.min(count, Math.floor((view.byteLength - table) / (2 * width)) - 1);
  if (!(inside > 0)) return nothing;
  if (inside < count) file.report(PART, `${count - inside} of ${count} entries are outside the file`);
  file.claims.push({ offset: range.offset + BigInt(table), size: BigInt((2 * inside + 1) * width), level: "decoded", what: PART });

  const number = (at: number) => (width === 4 ? BigInt(view.getUint32(at, true)) : view.getBigUint64(at, true));
  const first = number(table);
  const base = format.textStart === null ? 0n : view.getBigUint64(format.textStart, true) || findBase(file, section.address, first, mappings, relocations);
  if (base === null) {
    file.report(PART, "the program does not say where its code starts");
    return nothing;
  }
  const isCode = (at: bigint) => mappings.some(({ address: start, size, permissions }) => permissions.execute && at >= start && at < start + size);
  const symbols: EncodedSymbol[] = [];
  const own: GoFunction[] = [];
  for (let i = 0; i < inside; i++) {
    const at = table + i * 2 * width;
    const start = base + number(at);
    const size = base + number(at + 2 * width) - start;
    const about = Number(number(at + width)) + (format.functions === null ? 0 : table) + width; // the address of the function, and then its name
    if (!isCode(start) || size <= 0n || about + STACK_CHANGES + 4 > view.byteLength) continue;
    const name = textAt(view, field(format.names) + view.getInt32(about, true));
    if (!name) continue;
    symbols.push({ name, address: address(start), size, kind: "function", binding: "local", isHidden: false, table: "go", version: null });
    if (view.getUint32(about + STACK_CHANGES, true) === 0) continue;
    const traits = format.traits === null ? view.byteLength : about - width + format.traits;
    const [kind, flags] = traits + 2 <= view.byteLength ? [view.getUint8(traits), view.getUint8(traits + 1)] : [0, 0];
    own.push({ name, address: address(start), kind, flags });
  }
  return { symbols, conventions: findConventions(own) };
}

/** Since Go 1.26 the table does not have the address of the code, and only the description of the module does. */
function findBase(file: ElfFile, table: Address | bigint, first: bigint, mappings: readonly Mapping[], relocations: readonly ElfRelocation[]): bigint | null {
  const written = new Map<bigint, bigint>(relocations.filter(({ type }) => type === RELATIVE).map(({ address: at, addend }) => [at, addend]));
  const read = (at: bigint) => {
    const place = findInFile(mappings, address(at));
    return written.get(at) ?? (place && place.offset + 8n <= BigInt(file.bytes.length) ? BigInt.asUintN(64, file.signed64(place.offset)) : null);
  };
  const baseAt = (module: bigint) => {
    const start = read(module + FIRST_FUNCTION);
    return start !== null && mappings.some(({ address: from, size, permissions }) => permissions.execute && start >= from && start < from + size) ? start - first : null;
  };
  for (const [at, to] of written) if (to === table) {
    const base = baseAt(at);
    if (base !== null) return base;
  }
  for (const { address: start, source, permissions } of mappings) {
    if (!source || permissions.execute) continue;
    const view = new DataView(file.bytes.buffer, file.bytes.byteOffset + Number(source.offset), Number(source.size));
    for (let i = Number(-start & 7n); i + 8 <= view.byteLength; i += 8) {
      if (view.getBigUint64(i, true) !== table) continue;
      const base = baseAt(start + BigInt(i));
      if (base !== null) return base;
    }
  }
  return null;
}

const decoder = new TextDecoder();

function textAt(view: DataView, at: number): string {
  if (at < 0 || at >= view.byteLength) return "";
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const end = bytes.indexOf(0, at);
  return decoder.decode(bytes.subarray(at, end === -1 ? undefined : end));
}
