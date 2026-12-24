import type { DebugType, Member, TypeId, TypeTable } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";

/** A type without its other names, and without `const` and similar. null is void. */
export type Shape = Exclude<DebugType, { kind: "alias" | "qualified" }> | null;

/** A value in memory: a variable, or a part of one. */
export interface Value {
  /** As C writes it in an initializer: `.name` or `[13]`. A base has the name of its type. null: it has no name. */
  label: string | null;
  shape: Shape;
  at: Address;
  /** In bytes. It is less than the type says when the memory ends before. */
  size: number;
  bits: Member["bits"];
}

export interface Parts {
  kind: "array" | "record" | "union";
  count: number;
  at(index: number): Value;
}

/** Real types are made of a few others. A damaged file can have one that is made of itself. */
const MAX_DEPTH = 100;
const POINTER_SIZE = 8;

export function shapeOf(types: TypeTable, id: TypeId | null): Shape {
  for (let depth = 0; id !== null && depth < MAX_DEPTH; depth++) {
    const type = types.get(id);
    if (type.kind !== "alias" && type.kind !== "qualified") return type;
    id = type.of;
  }
  return null;
}

/** In bytes. null: the file does not say it. */
export function sizeOf(types: TypeTable, shape: Shape, depth = 0): number | null {
  if (shape === null || depth > MAX_DEPTH) return null;
  switch (shape.kind) {
    // Go describes a variable that holds a function without a pointer.
    case "pointer": case "function": return POINTER_SIZE;
    case "array": {
      const element = sizeOf(types, shapeOf(types, shape.of), depth + 1);
      return shape.counts.reduce<number | null>((size, count) => (size === null || count === null ? null : size * Number(count)), element);
    }
    case "other": return null;
    default: return shape.size === null ? null : Number(shape.size);
  }
}

/** What a value has inside. null: it is one value, such as a number. */
export function partsOf(types: TypeTable, { shape, at: start, size }: Value): Parts | null {
  const part = (label: string | null, shape: Shape, offset: number, bits: Member["bits"] = null): Value => ({
    label, shape, bits, at: address(start + BigInt(offset)), size: Math.max(0, Math.min(sizeOf(types, shape) ?? 0, size - offset)),
  });
  switch (shape?.kind) {
    case "array": {
      const [count, ...others] = shape.counts;
      const element: Shape = others.length > 0 ? { ...shape, counts: others } : shapeOf(types, shape.of);
      const elementSize = sizeOf(types, element);
      if (!elementSize) return null;
      const available = Math.floor(size / elementSize);
      return {
        kind: "array",
        count: count == null ? available : Math.min(Number(count), available),
        at: (index) => part(`[${index}]`, element, index * elementSize),
      };
    }
    case "struct": case "class": case "union": {
      // The place of a virtual base depends on the object, so its offset is not known.
      const members = shape.members.filter(({ kind, offset }) => kind !== "virtualBase" && offset >= 0n && offset < size);
      return {
        kind: shape.kind === "union" ? "union" : "record",
        count: members.length,
        at: (index) => {
          const { kind, name, type, offset, bits } = members[index]!;
          const shape = shapeOf(types, type);
          const label = kind === "base" ? (shape && "name" in shape ? shape.name : null) : name && `.${name}`;
          return part(label, shape, Number(offset), bits);
        },
      };
    }
    default: return null;
  }
}
