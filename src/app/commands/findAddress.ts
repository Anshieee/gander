import type { OpenImage } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Problem } from "./command.ts";

/** The address that text from the user means: a name, a number or a place such as `main+0x12`. */
export function findAddress({ names, memory }: OpenImage, text: string | undefined): Address | Problem {
  if (text === undefined) return { problem: "say a name or an address" };
  const found = names.find(text).filter((at) => memory.mappingOf(at));
  if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
  return found[0] ?? { problem: `there is nothing at ${text}. The command search finds names` };
}
