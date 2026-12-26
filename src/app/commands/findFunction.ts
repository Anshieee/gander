import { type DiscoveredFunction, nearNames, type OpenImage } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { Problem } from "./command.ts";

/** The function that text from the user means: a name, or an address inside it. */
export function findFunctionByText({ names, functions, memory }: OpenImage, text: string): DiscoveredFunction | Problem {
  const found = names.find(text).flatMap((address) => functions.startOf(address) ?? []);
  if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
  if (found.length > 0) return functions.at(found[0]!)!;
  const isThere = names.find(text).some((at) => memory.mappingOf(at));
  return { problem: isThere ? `no function has ${text}. The command code shows the instructions at any address` : `there is no function ${text}. ${nearNames(names, text)}` };
}
