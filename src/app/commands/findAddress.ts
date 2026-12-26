import type { OpenImage } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Problem } from "./command.ts";

const MAX_NEAR = 5;
/** Fewer letters are in too many names. */
const MIN_LETTERS = 3;

/** The address that text from the user means: a name, a number or a place such as `main+0x12`. */
export function findAddress({ image, names, memory }: OpenImage, text: string): Address | Problem {
  const found = names.find(text).filter((at) => memory.mappingOf(at));
  if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
  // The sections of a core dump are the ranges of the files, also where it has no bytes.
  const isLeftOut = image.details.elf.type === "core" && names.find(text).some((at) => image.sections.some(({ address, size }) => address !== null && at >= address && at < address + size));
  if (found.length === 0 && isLeftOut) return { problem: `the core dump does not have ${text}. Linux leaves out what is the same in a file, such as the code: look in the file of the program or of the library` };
  return found[0] ?? { problem: `there is nothing at ${text}. ${near(names, text)}` };
}

/** What to try when nothing has the name. Many programs call `__memcpy_chk` and not `memcpy`. */
function near(names: OpenImage["names"], text: string): string {
  if (/^[\d.]/.test(text)) return "The command mappings shows which addresses there are";
  const wanted = text.replace(/[+-](0x[0-9a-f]+|\d+)$/i, "").toLowerCase();
  if (wanted.length < MIN_LETTERS) return "The command search finds names";
  const found = [...new Set(Array.from(names.all(), ([name]) => name).filter((name) => name.toLowerCase().includes(wanted)))].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  if (found.length === 0) return "No name has these letters. The command imports shows what the file uses of libraries";
  return `Names with these letters: ${found.slice(0, MAX_NEAR).join(", ")}${found.length > MAX_NEAR ? `, and ${found.length - MAX_NEAR} more that the command search shows` : ""}`;
}
