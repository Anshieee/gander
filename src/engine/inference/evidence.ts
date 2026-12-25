import type { Address } from "../../shared/index.ts";
import type { Signature } from "../signatures/signatures.ts";
import { isRecord, nameOfType, pointedBy, shapeOfTyped, type Typed } from "./typed.ts";

/** Who says what a type is. `at`: the function that the user, an agent or a header declared, or the place of an import. "name": the function whose name in C++ says it. */
export type Origin = { kind: "user" | "agent" | "header" | "name"; at: Address } | { kind: "debugInfo" } | { kind: "library" };

/** The order of ADR 0003. */
const RANK: Record<Origin["kind"], number> = { user: 3, debugInfo: 2, header: 1, library: 1, name: 1, agent: 0 };

export const originOf = ({ origin }: Signature, at: Address): Origin => (origin === "debugInfo" || origin === "library" ? { kind: origin } : { kind: origin, at });

/** Something says that a value points to a record. */
export interface Evidence { target: Typed; origin: Origin }

export type Decision<T> =
  | { kind: "unknown" }
  | { kind: "decided"; value: T }
  /** They cannot all be true, so none of them counts. */
  | { kind: "conflict"; against: readonly T[] };

/** null: it is not a pointer to a record. */
export function pointedRecord(type: Typed): Typed | null {
  const target = pointedBy(type);
  return target && isRecord(shapeOfTyped(target)) ? target : null;
}

/** Two files of the source, or a program and a declaration, have their own copy of a record. */
export const isSameRecord = (a: Typed, b: Typed) => plainName(a) === plainName(b);

const plainName = (type: Typed) => nameOfType(type).replace(/^const /, "");

/** The record, the first record inside it, the first one inside that, and so on. All of them are at the same address. */
function firstRecords(record: Typed): Typed[] {
  const all = [record];
  for (let last: Typed | undefined = record; last && all.length < 20;) {
    const shape = shapeOfTyped(last);
    const first: Typed["id"] | null = isRecord(shape) && shape.kind !== "union" ? shape.members.find(({ kind, offset }) => kind !== "virtualBase" && offset === 0n)?.type ?? null : null;
    last = first === null ? undefined : { types: record.types, id: first };
    if (last && isRecord(shapeOfTyped(last))) all.push(last);
    else last = undefined;
  }
  return all;
}

/** A pointer to the first record can go where the other one is wanted: `struct conn { struct object base; }` is an object too. */
export const startsWith = (record: Typed, first: Typed) => firstRecords(record).some((each) => isSameRecord(each, first));

export const isRelated = (a: Typed, b: Typed) => startsWith(a, b) || startsWith(b, a);

const strongest = <T extends Evidence>(all: readonly T[]) => {
  const best = Math.max(...all.map(({ origin }) => RANK[origin.kind]));
  return all.filter(({ origin }) => RANK[origin.kind] === best);
};

/** What uses of one value need it to be. It is all of them at the same time, so the record that has the others at its start counts. */
export function decideNeeded<T extends Evidence>(all: readonly T[]): Decision<T> {
  const claims = strongest(all);
  if (claims.length === 0) return { kind: "unknown" };
  const value = claims.find(({ target }) => claims.every((other) => startsWith(target, other.target)));
  return value ? { kind: "decided", value } : { kind: "conflict", against: claims };
}

/** What different places give. The value is one of them each time, so only what all of them start with counts. */
export function decideGiven<T extends Evidence>(all: readonly T[]): Decision<T> {
  const claims = strongest(all);
  const [first] = claims;
  if (!first) return { kind: "unknown" };
  const target = firstRecords(first.target).find((each) => claims.every((other) => startsWith(other.target, each)));
  if (!target) return { kind: "conflict", against: claims };
  return { kind: "decided", value: claims.find((claim) => isSameRecord(claim.target, target)) ?? { ...first, target } };
}

/** What a parameter is, from what the function does with it and from what its callers give. */
export function decideParameter<T extends Evidence>(needed: Decision<T>, given: Decision<T>): Decision<T> {
  if (needed.kind === "conflict" || given.kind === "unknown") return needed;
  if (given.kind === "conflict" || needed.kind === "unknown") return given;
  const [better] = strongest([needed.value, given.value]);
  if (strongest([needed.value, given.value]).length === 1) return { kind: "decided", value: better! };
  return isRelated(needed.value.target, given.value.target) ? needed : { kind: "conflict", against: [needed.value, given.value] };
}
