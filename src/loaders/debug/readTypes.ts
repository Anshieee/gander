import { Table, type Tables } from "./tables.ts";
import type { DebugType, Member, NumberFormat, TypeId, TypeTable } from "./types.ts";

/** The kinds of children in reader/src/types.rs. */
const MEMBER_KINDS: Record<number, Member["kind"]> = { 1: "member", 2: "base", 3: "virtualBase" };
const VALUE = 4;
const PARAMETER = 5;
const DIMENSION = 6;

/** The numbers of DW_ATE_*. */
const FORMATS: Record<number, NumberFormat> = { 2: "boolean", 4: "float", 5: "signed", 6: "character", 7: "unsigned", 8: "character", 16: "character" };

const NO_SIZE = 2n ** 64n - 1n;

/** Reads each type when somebody asks for it, because a large program has millions. */
export function readTypes(tables: Tables): TypeTable {
  const known = new Map<TypeId, DebugType>();
  return {
    ids: Table.rows(0, tables.types.count) as TypeId[],
    get(id) {
      let type = known.get(id);
      if (!type) known.set(id, type = readType(tables, id));
      return type;
    },
  };
}

function readType(tables: Tables, id: TypeId): DebugType {
  const { types, children } = tables;
  const name = tables.name(types.optional(id, 1));
  const wide = types.wide(id, 2);
  const size = wide === NO_SIZE ? null : wide;
  const of = types.optional(id, 4) as TypeId | null;
  const extra = types.number(id, 7);
  const file = types.optional(id, 8);
  const declared = file === null ? null : { file: tables.string(file), line: types.number(id, 9) };
  const parts = Table.rows(types.number(id, 5), types.number(id, 6)).map((row) => ({
    kind: children.number(row, 6),
    name: tables.name(children.optional(row, 0)),
    type: children.optional(row, 1) as TypeId | null,
    value: children.signed(row, 2),
    bits: { first: children.number(row, 4), count: children.number(row, 5) },
  }));
  const record = (kind: "struct" | "class" | "union"): DebugType => ({
    kind, name, size, declared,
    members: parts.flatMap(({ kind, name, type, value, bits }) => {
      const member = MEMBER_KINDS[kind];
      return member ? [{ kind: member, name, type, offset: value, bits: bits.count > 0 ? bits : null }] : [];
    }),
  });
  // The kinds in reader/src/types.rs.
  switch (types.number(id, 0)) {
    case 0: return { kind: "other", name, tag: extra };
    case 1: return { kind: "number", name, size, format: FORMATS[extra] ?? "other" };
    case 2: return { kind: "pointer", syntax: "*", of };
    case 3: return { kind: "pointer", syntax: "&", of };
    case 4: return { kind: "pointer", syntax: "&&", of };
    case 5: return { kind: "qualified", qualifier: "const", of };
    case 6: return { kind: "qualified", qualifier: "volatile", of };
    case 7: return { kind: "qualified", qualifier: "restrict", of };
    case 8: return { kind: "qualified", qualifier: "_Atomic", of };
    case 9: return { kind: "alias", name, of, declared };
    case 10: return record("struct");
    case 11: return record("class");
    case 12: return record("union");
    case 13: {
      // The highest values of an unsigned enum arrive as negative ones.
      const base = of === null ? null : readType(tables, of);
      const unsigned = base?.kind === "number" && base.format === "unsigned";
      return { kind: "enum", name, size, declared, values: parts.filter(({ kind }) => kind === VALUE).map(({ name, value }) => ({ name, value: unsigned ? BigInt.asUintN(64, value) : value })) };
    }
    case 14: return { kind: "array", of, counts: parts.filter(({ kind }) => kind === DIMENSION).map(({ value }) => (value < 0n ? null : value)) };
    case 15: return { kind: "function", returns: of, parameters: parts.filter(({ kind }) => kind === PARAMETER).map(({ type }) => type), variadic: extra === 1 };
    default: throw new Error(`reader/src/types.rs gave the unknown kind ${types.number(id, 0)}`);
  }
}
