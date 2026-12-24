import type { RegisterValues } from "../../debugger/index.ts";
import type { CallArgument, Place } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { evaluate, type Machine } from "../crash/core/expression.ts";
import type { UnwoundFrame } from "../crash/core/unwind.ts";
import { DWARF } from "./registers.ts";

/** The registers of a function that did not return. */
export interface CallState extends UnwoundFrame {
  /** The vector registers, which are those of the code that runs. null: a signal came after the call, and the handler has others. */
  vectors: RegisterValues | null;
}

/** What a place needs from the process, and from the function that called. */
export interface PlaceSource {
  /** The bytes until the first one that is not there. */
  read(at: bigint, size: number): Uint8Array;
  /** null: the file is not in the source. */
  toRun(at: Address): Address | null;
  /** What a function called can change the register without giving it back. */
  isChangedByCalls(call: CallState, register: string): boolean;
  /** What a call got in a register or in a parameter, and the call that gave it. null: the debug information does not say it. */
  given(call: CallState, wanted: Pick<CallArgument, "register" | "parameter">): { place: Place; caller: CallState } | null;
}

/** The bytes of a variable that is not all in source. Each part that has none says why. */
export type Piece = { size: number; bytes: Uint8Array } | { size: number; missing: string };

export type PlaceValue =
  | { kind: "memory"; at: bigint }
  /** `at`: an address of the file. */
  | { kind: "file"; at: Address }
  | { kind: "pieces"; pieces: readonly Piece[] };

/** The words of gdb. */
export const REMOVED = "(optimized out)";
const NOT_SAVED = "(not saved)";
const NOT_READ = "(gander cannot read its place)";

/**
 * Finds a variable with `size` bytes in a call. `place` is null when the compiler removed it. `isKept`: the variable
 * is still there after the function that it called returns. Then the compiler knows that this function does not change
 * the register. gdb shows the register always, and lldb never.
 */
export function placeValue(place: Place | null, size: number, call: CallState, isKept: boolean, source: PlaceSource): PlaceValue {
  const missing = (missing: string): PlaceValue => ({ kind: "pieces", pieces: [{ size, missing }] });
  const known = (bytes: Uint8Array): PlaceValue => ({ kind: "pieces", pieces: [{ size, bytes: bytes.subarray(0, size) }] });
  switch (place?.kind) {
    case undefined: return missing(REMOVED);
    case "entryValue": case "removedParameter": {
      const given = source.given(call, place.kind === "entryValue" ? { register: place.register, parameter: null } : { register: null, parameter: place.parameter });
      return given ? placeValue(given.place, size, given.caller, true, source) : missing(REMOVED);
    }
    case "address": return { kind: "file", at: place.address };
    case "constant": return known(bytesOf(place.value));
    case "bytes": return known(place.bytes);
    case "register": {
      const bytes = registerOf(call, place.register, isKept, source);
      return bytes ? known(bytes) : missing(NOT_SAVED);
    }
    case "memory": {
      const bytes = registerOf(call, place.register, isKept, source);
      return bytes ? { kind: "memory", at: BigInt.asUintN(64, numberOf(bytes) + place.offset) } : missing(NOT_SAVED);
    }
    case "callFrame": return call.frameAddress === null ? missing(NOT_READ) : { kind: "memory", at: BigInt.asUintN(64, call.frameAddress + place.offset) };
    case "computed": {
      const machine: Machine = {
        registers: DWARF.map((name) => { const bytes = registerOf(call, name, isKept, source); return bytes && numberOf(bytes); }),
        load: (at) => { const bytes = source.read(at, 8); return bytes.length < 8 ? null : numberOf(bytes); },
        frame: call.frameAddress,
        toRun: (at) => source.toRun(address(at)),
        startValue: (register) => numberIn(placeValue({ kind: "entryValue", register: DWARF[register]! }, 8, call, isKept, source)),
      };
      const value = evaluate(place.expression, machine);
      if (value === null) return missing(REMOVED); // it needs a register that is lost
      return place.isValue ? known(bytesOf(value)) : { kind: "memory", at: value };
    }
    case "pieces": return { kind: "pieces", pieces: place.pieces.flatMap(({ size, place }) => piecesOf(size, placeValue(place, size, call, isKept, source), source)) };
    default: return missing(NOT_READ);
  }
}

/** The number in a value that is not in memory. null: it has none. */
export function numberIn(value: PlaceValue): bigint | null {
  const [piece] = value.kind === "pieces" ? value.pieces : [];
  return piece && "bytes" in piece ? numberOf(piece.bytes) : null;
}

/** Reads a part that is in memory, because another part can be in a register. */
function piecesOf(size: number, value: PlaceValue, source: PlaceSource): readonly Piece[] {
  if (value.kind === "pieces") return value.pieces;
  const at = value.kind === "memory" ? value.at : source.toRun(value.at);
  return [{ size, bytes: at === null ? new Uint8Array() : source.read(at, size) }];
}

/** null: nothing says which value it had in that call. */
function registerOf(call: CallState, name: string, isKept: boolean, source: PlaceSource): Uint8Array | null {
  const { vectors, isExact, registers } = call;
  const number = DWARF.indexOf(name);
  if (!isExact && !isKept && (number < 0 || source.isChangedByCalls(call, name))) return null;
  if (number < 0) return vectors?.get(name) ?? null;
  const value = registers[number];
  return value == null ? null : bytesOf(value);
}

const numberOf = (bytes: Uint8Array) => Buffer.from(bytes).readBigUInt64LE();

/** With 16 bytes, for the types that are bigger than a register. */
function bytesOf(value: bigint): Uint8Array {
  const bytes = Buffer.alloc(16);
  bytes.writeBigUInt64LE(BigInt.asUintN(64, value));
  bytes.writeBigInt64LE(value < 0n ? -1n : 0n, 8);
  return bytes;
}
