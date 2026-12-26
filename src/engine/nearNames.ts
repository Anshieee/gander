import type { Names } from "./names.ts";

const MAX_NEAR = 5;
/** Fewer letters are in too many names. */
const MIN_LETTERS = 3;

/** What to try when nothing has the name. Many programs call `__memcpy_chk` and not `memcpy`, and in Go `main` is `main.main`. */
export function nearNames(names: Names, text: string): string {
  if (/^[\d.]/.test(text)) return "The command mappings shows which addresses there are";
  const wanted = text.replace(/[+-](0x[0-9a-f]+|\d+)$/i, "");
  if (wanted.length < MIN_LETTERS) return "The command search finds names";
  const letters = wanted.toLowerCase();
  const found = [...new Set(Array.from(names.all(), ([name]) => name).filter((name) => name.toLowerCase().includes(letters)))];
  if (found.length === 0) return "No name has these letters. The command imports shows what the file uses of libraries";
  const isOther = (name: string) => Number(!isLastPart(name, wanted));
  found.sort((a, b) => isOther(a) - isOther(b) || a.length - b.length || (a < b ? -1 : 1));
  return `Names with these letters: ${found.slice(0, MAX_NEAR).join(", ")}${found.length > MAX_NEAR ? `, and ${found.length - MAX_NEAR} more that the command search shows` : ""}`;
}

/** `area` is the last part of `Shape::area`, and `main` of `main.main`. */
const isLastPart = (name: string, text: string) => name.endsWith(text) && /[.:]$/.test(name.slice(0, -text.length));
