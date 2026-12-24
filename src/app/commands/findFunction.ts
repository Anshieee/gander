import { type DiscoveredFunction, findFunction, type OpenImage } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Problem } from "./command.ts";

/** The function that text from the user means: a name, or an address inside it. */
export function findFunctionByText({ names, functions }: OpenImage, text: string | undefined): DiscoveredFunction | Problem {
  if (text === undefined) return { problem: "say which function, by name or address" };
  const found = names.find(text).flatMap((address) => findContaining(functions, address) ?? []);
  if (found.length > 1) return { problem: `${text} can be ${found.map(({ address }) => hex(address)).join(", ")}` };
  return found[0] ?? { problem: `there is no function ${text}` };
}

function findContaining(functions: OpenImage["functions"], address: Address): DiscoveredFunction | undefined {
  const found = findFunction(functions, address);
  if (!found) return undefined;
  const ranges = found.kind === "code" ? found.ranges : [found];
  return ranges.some((range) => address >= range.address && address < range.address + BigInt(range.size)) ? found : undefined;
}
