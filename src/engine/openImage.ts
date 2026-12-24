import type { Decoder } from "../decoder/index.ts";
import type { Image } from "../loaders/index.ts";
import { Code } from "./code/code.ts";
import { discoverFunctions } from "./discovery/discover.ts";
import type { DiscoveredFunction } from "./discovery/function.ts";
import { Names } from "./names.ts";

/** An image with its code decoded and its functions found. */
export interface OpenImage {
  image: Image;
  bytes: Uint8Array;
  code: Code;
  names: Names;
  /** In order of address. They never overlap. */
  functions: readonly DiscoveredFunction[];
}

export function openImage(decoder: Decoder, image: Image, bytes: Uint8Array): OpenImage {
  const code = new Code(decoder, image.mappings, bytes);
  const functions = discoverFunctions(code, image);
  return { image, bytes, code, functions, names: new Names(image.symbols, functions) };
}
