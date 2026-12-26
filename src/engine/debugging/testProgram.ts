import { PROGRAM } from "../../debugger/testServer.ts";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { analyzeImage, type OpenImage } from "../openImage.ts";
import type { FileNames } from "./expression.ts";

/** Opens a fixture as the engine does. */
export async function openProgram(path: string): Promise<OpenImage> {
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
}

/** The program that the tests debug. */
export const open = await openProgram(PROGRAM);
export const functionNamed = (name: string) => open.functions.addresses(0, 100).find((start) => open.names.ofFunction(start) === name)!;
/** The addresses are those of the program. */
export const inProgram = (at: Address) => ({ path: PROGRAM, address: at });
/** For expressions that name nothing of the file. */
export const NO_FILE: FileNames = { find: (name) => ({ problem: `there is nothing at ${name}` }), sizeAt: () => null, has: () => false };
