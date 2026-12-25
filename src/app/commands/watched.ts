import type { OpenImage, WatchQuestion } from "../../engine/index.ts";
import { address } from "../../shared/index.ts";
import type { Problem } from "./command.ts";
import { findAddress } from "./findAddress.ts";

const MAX_SIZE = 4096;

/** Reads `write:counter`, `write:main_table+0x10:8` or `write:0x7f3a10:4`. An address that is not in the file is one of the process, such as one of the heap. */
export function findWatched(opened: OpenImage, path: string, text: string): WatchQuestion | Problem {
  const [, place = "", sizeText] = /^write:(.+?)(?::(0x[0-9a-f]+|\d+))?$/i.exec(text) ?? [];
  if (place === "") return { problem: `${text} has no place. It can be write:counter, write:0x4c5010:8 or write:table+0x10:4` };
  const found = findAddress(opened, place);
  const isInFile = typeof found !== "object";
  if (!isInFile && !/^0x[0-9a-f]+$/i.test(place)) return found;
  const variable = isInFile ? opened.variables.at(found) : null;
  const size = sizeText !== undefined ? Number(sizeText) : variable?.address === found ? variable.size : null;
  if (size === null) return { problem: `gander does not know how many bytes ${place} has. Say it, as in write:${place}:8` };
  if (size < 1 || size > MAX_SIZE) return { problem: `${text} has to be from 1 to ${MAX_SIZE} bytes` };
  return { name: place, at: isInFile ? { path, address: found } : address(BigInt(place)), size };
}
