import type { SourceLine } from "./lineTable.ts";

/** A type in the debug information of one image. */
export type TypeId = number & { readonly brand: "TypeId" };

export type NumberFormat = "signed" | "unsigned" | "float" | "boolean" | "character" | "other";

/** `of: null` is void. */
export type DebugType =
  | { kind: "number"; name: string | null; size: bigint | null; format: NumberFormat }
  | { kind: "pointer"; syntax: "*" | "&" | "&&"; of: TypeId | null }
  | { kind: "qualified"; qualifier: "const" | "volatile" | "restrict" | "_Atomic"; of: TypeId | null }
  | { kind: "alias"; name: string | null; of: TypeId | null; declared: SourceLine | null }
  | RecordType
  | EnumType
  /** A count of null is not known, as in `extern int list[]`. */
  | { kind: "array"; of: TypeId | null; counts: readonly (bigint | null)[] }
  | { kind: "function"; returns: TypeId | null; parameters: readonly (TypeId | null)[]; variadic: boolean }
  /** One that gander does not describe, with its number in DWARF. */
  | { kind: "other"; name: string | null; tag: number };

export interface RecordType {
  kind: "struct" | "class" | "union";
  name: string | null;
  /** null: the type is only announced, and its members are in another file. */
  size: bigint | null;
  /** Where the source has it. */
  declared: SourceLine | null;
  members: readonly Member[];
}

export interface Member {
  /** "base": the members of another record. "virtualBase": the same, at a place that the program looks up. */
  kind: "member" | "base" | "virtualBase";
  name: string | null;
  type: TypeId | null;
  /** In bytes. For "virtualBase" it is 0. */
  offset: bigint;
  /** For a bit field: the first bit after `offset`, and how many there are. */
  bits: { first: number; count: number } | null;
}

export interface EnumType { kind: "enum"; name: string | null; size: bigint | null; declared: SourceLine | null; values: readonly { name: string | null; value: bigint }[] }

export interface TypeTable {
  readonly ids: Iterable<TypeId>;
  get(id: TypeId): DebugType;
}
