import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage } from "../../loaders/index.ts";
import type { Diagnostic } from "../../shared/index.ts";
import { analysisOf, type OpenImage, openImage, restoreAnalysis } from "../openImage.ts";
import { readAnalysis, writeAnalysis } from "./analysisFile.ts";
import { debugFile } from "./debugFile.ts";
import { EditFile } from "../edits/editFile.ts";
import { Edits } from "../edits/edits.ts";
import { readLibc } from "../signatures/libc.ts";
import type { Folders } from "./folders.ts";
import { hashOf } from "./hash.ts";
import { readAllDebugInfo } from "./splitDebugFiles.ts";

/** The analysis of less code than this takes less than half a second, so it is not worth a file. */
const MIN_CODE = 2 ** 20;

/** A file that gander opened. */
export interface OpenFile {
  hash: string;
  image: OpenImage;
  diagnostics: readonly Diagnostic[];
  /** Keeps the analysis for the next time, when it ended. Gives the reason when it cannot. */
  saveAnalysis(): Promise<string | null>;
}

/** Opens a file with the functions that are known without an analysis, or with all of them when an earlier one is saved. */
export async function openFile(path: string, folders: Folders): Promise<OpenFile | { problem: string }> {
  const bytes = await Bun.file(path).bytes();
  const hashing = hashOf(bytes);
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") return { problem: loaded.reason };
  const hash = await hashing;
  // An object file has other bytes after gander links it, and its hash does not say which.
  const saved = loaded.bytes === bytes ? { alone: debugFile(folders.cache, hash), whole: debugFile(folders.cache, `${hash}.split`) } : null;
  const debug = await readAllDebugInfo(path, loaded.image, loaded.bytes, saved);
  const decoder = await openDecoder();
  const image = openImage(decoder, loaded.image, debug, loaded.bytes, {
    edits: openEdits(folders, hash),
    libc: loaded.image.imports.length > 0 ? await readLibc() : null,
  });
  const analysis = image.code.size < MIN_CODE ? null : readAnalysis(folders.cache, hash);
  if (analysis) restoreAnalysis(image, analysis);
  return {
    hash, image,
    diagnostics: [...loaded.image.diagnostics, ...debug.diagnostics],
    async saveAnalysis() {
      const result = analysis || image.code.size < MIN_CODE ? null : analysisOf(image);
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

/** The edits of a file, without opening it. */
export const readEdits = async (path: string, folders: Folders) => openEdits(folders, await hashOf(await Bun.file(path).bytes()));

const openEdits = (folders: Folders, hash: string) => new Edits(new EditFile(join(folders.data, `${hash}.db`)));
