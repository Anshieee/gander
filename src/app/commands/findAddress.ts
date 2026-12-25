import type { OpenImage } from "../../engine/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { Problem } from "./command.ts";

/** The address that text from the user means: a name, a number, or a place as the answers have it, such as `main+0x12` or `.data+0x40`. */
export function findAddress({ names, memory, image }: OpenImage, text: string | undefined): Address | Problem {
  if (text === undefined) return { problem: "say a name or an address" };
  let all = names.find(text);
  const [, start, distance] = /^(.+)\+(0x[0-9a-f]+|\d+)$/i.exec(text) ?? [];
  if (all.length === 0 && start !== undefined) {
    const sections = image.sections.flatMap(({ name, address }) => (name === start && address !== null ? [address] : []));
    all = [...names.find(start), ...sections].map((at) => address(at + BigInt(distance!)));
  }
  const found = all.filter((at) => memory.mappingOf(at));
  if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
  return found[0] ?? { problem: `there is nothing at ${text}. The command search finds names` };
}
