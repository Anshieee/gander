import type { Address } from "../../shared/index.ts";

/** What there is to compile: the types by name, and the text and the name of each prototype. */
export interface DeclaredText {
  types: ReadonlyMap<string, string>;
  prototypes: ReadonlyMap<Address, { name: string; text: string }>;
}

const PREFIX = "gander_";

const isInclude = (name: string) => name.startsWith("#");

/** Writes one source with all the declarations. Each function has its address as name, because two can have the same one in C. */
export function writeSource({ types, prototypes }: DeclaredText): string {
  const lines = [writeTypes(types)];
  // The compiler describes a function only when it has code.
  for (const [address, { name, text }] of prototypes) lines.push(`#line 1 "${name}"`, `${text.replace(nameIn(name), `${PREFIX}${address.toString(16)}`)} { for (;;); }`);
  return `${lines.join("\n")}\n`;
}

export function writeTypes(types: ReadonlyMap<string, string>): string {
  const lines = [...types.values()].filter(isInclude).flatMap((text) => ['#line 1 "include"', text]);
  for (const [name, text] of inOrder(types)) lines.push(`#line 1 "${name}"`, `${text};`);
  return lines.join("\n");
}

/** The names of the types that the text has itself, and not its headers: `Shape` for `struct Shape`. */
export const writtenIn = ({ types }: DeclaredText) => new Set([...types.keys()].filter((name) => !isInclude(name)).flatMap((name) => name.split(", ").map((each) => each.replace(/^(?:struct|union|enum) /, ""))));

/** The address of the function that a name of the source means. null: it is not one of ours, but one of a header. */
export function addressIn(name: string | null): Address | null {
  return name?.startsWith(PREFIX) ? BigInt(`0x${name.slice(PREFIX.length)}`) as Address : null;
}

/** The parameters come after the name, and also after the name of a type such as `struct parse *parse(int)`. */
const nameIn = (name: string) => new RegExp(`\\b${name}\\b(?=\\s*\\()`);

/** A type goes after the ones that it needs whole. A pointer to a record does not need the record. */
function inOrder(types: ReadonlyMap<string, string>): Map<string, string> {
  const ordered = new Map<string, string>();
  const own = [...types].filter(([name]) => !isInclude(name));
  const uses = own.map(([name]) => name.split(", ").map((each) => new RegExp(`\\b${each.replace(" ", "\\s+")}\\b${/^(?:struct|union) /.test(each) ? "(?!\\s*\\*)" : ""}`)));
  const started = new Set<string>();
  const add = ([name, text]: [string, string]) => {
    if (started.has(name)) return;
    started.add(name);
    own.forEach((other, i) => {
      if (uses[i]!.some((use) => use.test(text))) add(other);
    });
    ordered.set(name, text);
  };
  own.forEach(add);
  return ordered;
}
