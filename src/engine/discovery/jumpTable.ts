import type { Instruction } from "../../decoder/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Code } from "../code/code.ts";
import type { Memory } from "../memory.ts";
import type { PathValues, Value } from "./values.ts";

/**
 * A place that a computed jump reads its target from. `limit` is what the program checks about the
 * index on the way to the jump. "exact": it compares it. "atMost": it only keeps the low bits, or
 * nothing, because the compiler knows that the index is valid.
 */
export interface JumpTable {
  address: Address;
  limit: { kind: "exact" | "atMost"; entries: number };
  /** The entries are distances from here. null: they are addresses. */
  base: Address | null;
}

/** A switch with more cases than this is not credible. */
const MAX_ENTRIES = 1 << 16;

/** The table that a computed jump reads, such as the one of a switch. */
export function findJumpTable({ operation }: Instruction, values: PathValues): JumpTable | null {
  let target: Value;
  if (operation.kind === "jumpToRegister") target = values.register(operation.register);
  else if (operation.kind === "jumpToMemory") target = values.load(operation.from, 8);
  else return null;

  const base = target.kind === "sum" ? target.base : null;
  const entry = target.kind === "sum" ? target.entry : target;
  if (entry.kind !== "entry" || entry.width !== entrySize(base)) return null;
  const limit = values.limitOf(entry.index);
  if (!limit || limit.below > MAX_ENTRIES) return { address: entry.table, base, limit: { kind: "atMost", entries: MAX_ENTRIES } };
  return { address: entry.table, base, limit: { kind: limit.from === "checked" ? "exact" : "atMost", entries: Number(limit.below) } };
}

/** The targets of the table, up to its limit or to `end`. null: the entry is not in the file. */
export function* readTargets(memory: Memory, { address: table, base, limit }: JumpTable, end: Address | null): Generator<Address | null> {
  const size = entrySize(base);
  for (let i = 0; i < limit.entries; i++) {
    const at = address(table + BigInt(i * size));
    if (end !== null && at >= end) return;
    yield base === null ? memory.readPointer(at) : readRelative(memory, at, base);
  }
}

/** The targets of a table that only has its address and its size: compilers write addresses, or distances from the table. null: neither goes to code. */
export function readTable(memory: Memory, code: Code, table: Address, entries: number): Address[] | null {
  for (const base of [null, table]) {
    const targets = [...readTargets(memory, { address: table, base, limit: { kind: "exact", entries } }, null)];
    if (targets.every((to) => to !== null && code.positionOf(to) !== null && !code.isData(to))) return targets as Address[];
  }
  return null;
}

const entrySize = (base: Address | null) => (base === null ? 8 : 4);

function readRelative(memory: Memory, at: Address, base: Address): Address | null {
  const distance = memory.readInt32(at);
  return distance === null ? null : address(BigInt.asUintN(64, base + BigInt(distance)));
}
