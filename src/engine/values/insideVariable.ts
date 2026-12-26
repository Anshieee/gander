import type { TypeTable } from "../../loaders/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { type Parts, partsOf, shapeOf, type Value } from "./shape.ts";

/** The name of a place after the start of a variable: `sc.files` or `list[2]` as its type says it, and `sc+0x9` or `sc.files+0x1` for what the type does not have. null: no variable with a name has it. */
export function insideVariable({ debug: { types }, functions, names, variables }: OpenImage, at: Address): string | null {
  const variable = variables.at(at);
  const { address: start } = variable ?? names.sizedAt(at) ?? {};
  if (start === undefined || start === at || functions.startOf(start) !== null) return null;
  const name = variable?.name ?? names.at(start);
  if (name === null) return null;
  const { path, from } = variable ? pathTo(types, { label: null, shape: shapeOf(types, variable.type), at: start, size: variable.size, bits: null }, at) : { path: "", from: start };
  return `${name}${path}${from === at ? "" : `+${hex(at - from)}`}`;
}

/** The smallest part that has an address, or the largest one that starts there, such as `.list[2].name`. `from`: where it starts. */
function pathTo(types: TypeTable, value: Value, at: Address): { path: string; from: Address } {
  let path = "";
  while (value.at !== at) {
    const parts = partsOf(types, value);
    // Nothing says which part of a union it is now.
    const part = parts && parts.kind !== "union" ? partWith(parts, at) : null;
    if (part === null || part.bits !== null) break;
    // C++ uses the members of a base without its name, and C those of a member without one.
    const hasName = part.label !== null && /^[.[]/.test(part.label);
    if (!hasName && part.at === at) break;
    if (hasName) path += part.label;
    value = part;
  }
  return { path, from: value.at };
}

function partWith(parts: Parts, at: Address): Value | null {
  // An array can have millions, all of the same size.
  if (parts.kind === "array") {
    const first = parts.at(0);
    const index = parts.count === 0 ? 0 : Number((at - first.at) / BigInt(first.size));
    return index < parts.count ? parts.at(index) : null;
  }
  for (let i = 0; i < parts.count; i++) {
    const part = parts.at(i);
    if (at >= part.at && at < part.at + BigInt(part.size)) return part;
  }
  return null;
}
