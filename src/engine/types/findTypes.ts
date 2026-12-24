import type { DebugType, TypeTable } from "../../loaders/index.ts";
import { typeText } from "./typeText.ts";

export type NamedType = Extract<DebugType, { kind: "struct" | "class" | "union" | "enum" | "alias" }>;

/**
 * The types with a name, without repeats: each file of the source has its own copy of the types that it
 * uses. A type that is only announced is left out when the image also has all of it.
 */
export function findTypes(types: TypeTable, name?: string): NamedType[] {
  const byText = new Map<string, NamedType>();
  for (const id of types.ids) {
    const type = types.get(id);
    if (!isNamed(type) || type.name === null || (name !== undefined && type.name !== name)) continue;
    const text = keyOf(types, type);
    if (!byText.has(text)) byText.set(text, type);
  }
  const all = [...byText.values()];
  const complete = new Set(all.filter((type) => type.kind === "alias" || type.size !== null).map(({ name }) => name));
  return all.filter((type) => type.kind === "alias" || type.size !== null || !complete.has(type.name));
}

function isNamed(type: DebugType): type is NamedType {
  return type.kind === "struct" || type.kind === "class" || type.kind === "union" || type.kind === "enum" || type.kind === "alias";
}

/** Two copies of the same type have the same key. */
function keyOf(types: TypeTable, type: NamedType): string {
  const { kind, name } = type;
  if (kind === "alias") return `alias ${name} ${typeText(types, type.of)}`;
  const parts = kind === "enum" ? type.values.map((entry) => `${entry.name}=${entry.value}`) : type.members.map((member) => `${member.offset} ${member.name} ${typeText(types, member.type)}`);
  return `${kind} ${name} ${type.size} ${parts.join(";")}`;
}
