import type { DiscoveredFunction, OpenImage } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import type { Problem } from "./command.ts";

/** The function that text from the user means: a name, or an address inside it. */
export function findFunctionByText({ names, functions }: OpenImage, text: string | undefined): DiscoveredFunction | Problem {
  if (text === undefined) return { problem: "say which function, by name or address" };
  const found = names.find(text).flatMap((address) => functions.startOf(address) ?? []);
  if (found.length > 1) return { problem: `${text} can be ${found.map(hex).join(", ")}` };
  return found.length === 0 ? { problem: `there is no function ${text}. The command search finds names` } : functions.at(found[0]!)!;
}
