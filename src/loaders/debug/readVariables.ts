import { Table, type Tables } from "./tables.ts";
import type { TypeId } from "./types.ts";
import type { DebugVariable, Place } from "./variables.ts";

/** The registers of x86-64 by their number in DWARF. */
const REGISTERS = [
  "rax", "rdx", "rcx", "rbx", "rsi", "rdi", "rbp", "rsp", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15", "rip",
  ...Array.from({ length: 16 }, (_, i) => `xmm${i}`), ...Array.from({ length: 8 }, (_, i) => `st${i}`),
];
/** undefined: gander does not know the register. */
export const registerNamed = (number: number): string | undefined => REGISTERS[number];

/** The end of a place that is always valid. */
const ALWAYS = 2n ** 64n - 1n;

export interface VariablesOfFunction { parameters: DebugVariable[]; results: DebugVariable[]; locals: DebugVariable[] }

/** The numbers of `Role` in reader/src/variables.rs. */
const ROLES = ["locals", "parameters", "results"] as const;

/** The variables by the number of their function. The ones of `null` are global. */
export function readVariables(tables: Tables): Map<number | null, VariablesOfFunction> {
  const { variables, locations, ranges } = tables;
  const byFunction = new Map<number | null, VariablesOfFunction>();
  for (const row of Table.rows(0, variables.count)) {
    const owner = variables.optional(row, 0);
    let all = byFunction.get(owner);
    if (!all) byFunction.set(owner, all = { parameters: [], results: [], locals: [] });
    all[ROLES[variables.number(row, 3)]!].push({
      name: tables.name(variables.optional(row, 1)),
      type: variables.optional(row, 2) as TypeId | null,
      places: Table.rows(variables.number(row, 4), variables.number(row, 5)).map((at) => ({
        range: locations.wide(at, 2) === ALWAYS ? null : { start: locations.address(at, 0), end: locations.address(at, 2) },
        place: readPlace(tables, locations, at)!,
      })),
      scope: variables.number(row, 7) === 0 ? null : Table.rows(variables.number(row, 6), variables.number(row, 7)).map((at) => ({ start: ranges.address(at, 0), end: ranges.address(at, 2) })),
    });
  }
  return byFunction;
}

/** The kinds in reader/src/places.rs. null: a part of a variable that has no place. */
export function readPlace(tables: Tables, locations: Table, at: number): Place | null {
  const number = locations.number(at, 7);
  const register = registerNamed(number);
  const bytes = () => tables.bytes.subarray(locations.number(at, 4), locations.number(at, 4) + number);
  switch (locations.number(at, 6)) {
    case 1: return { kind: "address", address: locations.address(at, 4) };
    case 2: return register ? { kind: "register", register } : { kind: "other" };
    case 3: return register ? { kind: "memory", register, offset: locations.signed(at, 4) } : { kind: "other" };
    case 4: return { kind: "callFrame", offset: locations.signed(at, 4) };
    case 5: return { kind: "constant", value: locations.signed(at, 4) };
    case 6: return register ? { kind: "entryValue", register } : { kind: "other" };
    case 7: return { kind: "computed", expression: bytes(), isValue: false };
    case 8: return { kind: "computed", expression: bytes(), isValue: true };
    case 9: return { kind: "pieces", pieces: Table.rows(locations.number(at, 4), number).map((row) => ({ size: tables.pieces.number(row, 0), place: readPlace(tables, tables.pieces, row) })) };
    case 10: return { kind: "bytes", bytes: bytes() };
    case 11: return null;
    case 12: return { kind: "removedParameter", parameter: locations.number(at, 4) };
    default: return { kind: "other" };
  }
}
