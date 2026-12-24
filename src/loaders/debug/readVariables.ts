import { Table, type Tables } from "./tables.ts";
import type { TypeId } from "./types.ts";
import type { DebugVariable, Place } from "./variables.ts";

/** The registers of x86-64 by their number in DWARF. */
const REGISTERS = [
  "rax", "rdx", "rcx", "rbx", "rsi", "rdi", "rbp", "rsp", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15", "rip",
  ...Array.from({ length: 16 }, (_, i) => `xmm${i}`), ...Array.from({ length: 8 }, (_, i) => `st${i}`),
];
/** The end of a place that is always valid. */
const ALWAYS = 2n ** 64n - 1n;

export interface VariablesOfFunction { parameters: DebugVariable[]; locals: DebugVariable[] }

/** The variables by the number of their function. The ones of `null` are global. */
export function readVariables(tables: Tables): Map<number | null, VariablesOfFunction> {
  const { variables, locations } = tables;
  const byFunction = new Map<number | null, VariablesOfFunction>();
  for (const row of Table.rows(0, variables.count)) {
    const owner = variables.optional(row, 0);
    let all = byFunction.get(owner);
    if (!all) byFunction.set(owner, all = { parameters: [], locals: [] });
    (variables.number(row, 3) === 1 ? all.parameters : all.locals).push({
      name: tables.name(variables.optional(row, 1)),
      type: variables.optional(row, 2) as TypeId | null,
      places: Table.rows(variables.number(row, 4), variables.number(row, 5)).map((at) => ({
        range: locations.wide(at, 2) === ALWAYS ? null : { start: locations.address(at, 0), end: locations.address(at, 2) },
        place: readPlace(locations, at),
      })),
    });
  }
  return byFunction;
}

/** The kinds in reader/src/variables.rs. */
function readPlace(locations: Table, at: number): Place {
  const register = REGISTERS[locations.number(at, 7)];
  switch (locations.number(at, 6)) {
    case 1: return { kind: "address", address: locations.address(at, 4) };
    case 2: return register ? { kind: "register", register } : { kind: "other" };
    case 3: return register ? { kind: "memory", register, offset: locations.signed(at, 4) } : { kind: "other" };
    case 4: return { kind: "callFrame", offset: locations.signed(at, 4) };
    case 5: return { kind: "constant", value: locations.signed(at, 4) };
    case 6: return register ? { kind: "entryValue", register } : { kind: "other" };
    default: return { kind: "other" };
  }
}
