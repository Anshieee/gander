import type { Decoder } from "../decoder/index.ts";
import type { DebugInfo, Image } from "../loaders/index.ts";
import { Code } from "./code/code.ts";
import { discoverFunctions } from "./discovery/discover.ts";
import type { DiscoveredFunction } from "./discovery/function.ts";
import { Memory } from "./memory.ts";
import { Names } from "./names.ts";

/** An image with its code decoded and its functions found. */
export interface OpenImage {
  image: Image;
  debug: DebugInfo;
  memory: Memory;
  code: Code;
  names: Names;
  /** In order of address. They never overlap. */
  functions: readonly DiscoveredFunction[];
}

export function openImage(decoder: Decoder, image: Image, debug: DebugInfo, bytes: Uint8Array): OpenImage {
  const code = new Code(decoder, image, bytes);
  const memory = new Memory(image, bytes);
  const functions = discoverFunctions(code, memory, image, debug.functions);
  return { image, debug, memory, code, functions, names: new Names(debug.functions, image.symbols, functions) };
}
