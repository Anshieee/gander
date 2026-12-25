import type { ImageSymbol } from "../loaders/index.ts";

type Named = Pick<ImageSymbol, "name" | "binding">;

const BINDINGS = { global: 0, weak: 1, local: 2 };
const underscores = (name: string) => /^_*/.exec(name)![0].length;

/** Of two names for one thing, the first is the one that people know: `read`, and then `__read` and `__libc_read`. */
export function compareNames(a: Named, b: Named): number {
  return Number(a.binding === "local") - Number(b.binding === "local") || underscores(a.name) - underscores(b.name)
    || BINDINGS[a.binding] - BINDINGS[b.binding] || a.name.length - b.name.length || (a.name === b.name ? 0 : a.name > b.name ? -1 : 1);
}
