import type { Decoder } from "../decoder/index.ts";
import type { DebugFunction, DebugInfo, Image } from "../loaders/index.ts";
import type { Address } from "../shared/index.ts";
import { Code } from "./code/code.ts";
import { discoverFunctions } from "./discovery/discover.ts";
import type { DiscoveredFunction } from "./discovery/function.ts";
import { Memory } from "./memory.ts";
import { Names } from "./names.ts";

/** An image with its code decoded and its functions found. */
export interface OpenImage {
  image: Image;
  debug: DebugInfo;
  /** The functions of `debug` by their first address. */
  debugFunctions: ReadonlyMap<Address, DebugFunction>;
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
  return {
    image, debug, memory, code, functions,
    debugFunctions: new Map(debug.functions.map((entry) => [entry.ranges[0]!.start, entry])),
    names: new Names(debug, image.symbols, functions),
  };
}
