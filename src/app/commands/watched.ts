import { type OpenImage, parseNumber, type WatchQuestion } from "../../engine/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Problem } from "./command.ts";
import { fileNames } from "./fileNames.ts";
import { findAddress } from "./findAddress.ts";

const MAX_SIZE = 4096;

/** Reads `write:counter`, `write:main_table+0x10:8` or `write:0x7f3a10:4`. An address that is not in the file is one of the process, such as one of the heap. */
export function findWatched(opened: OpenImage, path: string, text: string): WatchQuestion | Problem {
  const [, place = "", sizeText] = /^write:(.+?)(?::(0x[0-9a-f]+|\d+))?$/i.exec(text) ?? [];
  if (place === "") return { problem: `${text} has no place. It can be write:counter, write:0x4c5010:8 or write:table+0x10:4` };
  const found = findPlace(opened, place);
  if ("problem" in found) return found;
  const { at, isInFile } = found;
  const size = sizeText !== undefined ? Number(sizeText) : isInFile ? fileNames(opened).sizeAt(at) : null;
  if (size === null) return { problem: `gander does not know how many bytes ${place} has. Say it, as in write:${place}:8` };
  if (size < 1 || size > MAX_SIZE) return { problem: `${text} has to be from 1 to ${MAX_SIZE} bytes` };
  return { name: place, at: isInFile ? { path, address: at } : at, size };
}

/** As `--read`, it takes `table+8*4`. A number that is not in the file, also with a sum, is an address of the process. */
function findPlace(opened: OpenImage, place: string): { at: Address; isInFile: boolean } | Problem {
  const found = findAddress(opened, place);
  if (typeof found !== "object") return { at: found, isInFile: true };
  const number = parseNumber(place, fileNames(opened));
  if ("problem" in number || number.constant === null || number.constant < 0n) return found;
  const at = address(number.constant);
  const isInFile = opened.memory.mappingOf(at) !== null;
  return isInFile || !number.isName ? { at, isInFile } : found;
}
