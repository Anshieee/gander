import { stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { type DebugInfo, type Image, readDebugInfo, type SplitFile } from "../../loaders/index.ts";

/** Reads the debug information of a program, also what is in its .dwp file or in its .dwo files. */
export async function readAllDebugInfo(program: string, image: Image, bytes: Uint8Array): Promise<DebugInfo> {
  const debug = await readDebugInfo(image, bytes);
  if (debug.missingFiles.length === 0) return debug;
  const files = await findSplitFiles(program, debug.missingFiles);
  return files.length === 0 ? debug : readDebugInfo(image, bytes, files);
}

/**
 * Each .dwo file has the number of its unit, so a file that is not the right one does no harm. The program says
 * where they are, but it can come from anywhere, so gander only believes it when the program is still in the
 * folder where it was built.
 */
async function findSplitFiles(program: string, missing: readonly SplitFile[]): Promise<Uint8Array[]> {
  const folder = resolve(dirname(program));
  const together = await readFile(`${resolve(program)}.dwp`);
  if (together) return [together];
  const found = new Map<string, Uint8Array>();
  for (const { folder: built, name } of missing) {
    const places = [join(folder, basename(name)), ...(isInside(folder, built) ? [resolve(built, name)] : [])];
    for (const place of places) {
      const bytes = found.get(place) ?? await readFile(place);
      if (bytes) found.set(place, bytes);
    }
  }
  return [...found.values()];
}

const isInside = (folder: string, outer: string) => outer.startsWith("/") && !relative(outer, folder).startsWith("..");

/** null: it is not there, or it is something else, such as a device. */
async function readFile(path: string): Promise<Uint8Array | null> {
  const found = await stat(path).catch(() => null);
  return found?.isFile() ? Bun.file(path).bytes().catch(() => null) : null;
}
