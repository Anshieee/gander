import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import type { Diagnostic } from "../../shared/index.ts";
import { analysisOf, type OpenImage, openImage, restoreAnalysis } from "../openImage.ts";
import { readAnalysis, writeAnalysis } from "./analysisFile.ts";
import type { Folders } from "./folders.ts";

/** The analysis of less code than this takes less than half a second, so it is not worth a file. */
const MIN_CODE = 2 ** 20;

/** A file that gander opened. */
export interface OpenFile {
  image: OpenImage;
  diagnostics: readonly Diagnostic[];
  /** Keeps the analysis for the next time, when it ended. Gives the reason when it cannot. */
  saveAnalysis(): Promise<string | null>;
}

/** Opens a file with the functions that are known without an analysis, or with all of them when an earlier one is saved. */
export async function openFile(path: string, folders: Folders): Promise<OpenFile | { problem: string }> {
  const bytes = await Bun.file(path).bytes();
  const hashing = crypto.subtle.digest("SHA-256", bytes); // in another thread
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") return { problem: loaded.reason };
  const debug = await readDebugInfo(loaded.image, bytes);
  const image = openImage(await openDecoder(), loaded.image, debug, bytes);

  const hash = new Uint8Array(await hashing).toHex();
  const saved = image.code.size < MIN_CODE ? null : readAnalysis(folders.cache, hash);
  if (saved) restoreAnalysis(image, saved);
  return {
    image,
    diagnostics: [...loaded.image.diagnostics, ...debug.diagnostics],
    async saveAnalysis() {
      const result = saved || image.code.size < MIN_CODE ? null : analysisOf(image);
      if (!result) return null;
      try {
        await writeAnalysis(folders.cache, hash, result);
        return null;
      } catch (error) {
        return `the analysis cannot be saved: ${(error as Error).message}`;
      }
    },
  };
}
