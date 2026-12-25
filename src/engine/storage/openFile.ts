import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage } from "../../loaders/index.ts";
import type { Diagnostic } from "../../shared/index.ts";
import { analysisOf, type OpenImage, openImage, restoreAnalysis } from "../openImage.ts";
import { readAnalysis, writeAnalysis } from "./analysisFile.ts";
import { EditFile } from "../edits/editFile.ts";
import { Edits } from "../edits/edits.ts";
import { readLibc } from "../signatures/libc.ts";
import type { Folders } from "./folders.ts";
import { hashOf } from "./hash.ts";
import { readAllDebugInfo } from "./splitDebugFiles.ts";
import { readTexts, writeTexts } from "./textsFile.ts";

/** The analysis of less code than this takes less than half a second, so it is not worth a file. */
const MIN_CODE = 2 ** 20;

/** A file that gander opened. */
export interface OpenFile {
  hash: string;
  image: OpenImage;
  diagnostics: readonly Diagnostic[];
  /** Keeps the analysis for the next time, when it ended. Gives the reason when it cannot. */
  saveAnalysis(): Promise<string | null>;
  /** The same for the texts in the code, when a search had to find them. */
  saveTexts(): Promise<string | null>;
}

/** Opens a file with the functions that are known without an analysis, or with all of them when an earlier one is saved. */
export async function openFile(path: string, folders: Folders): Promise<OpenFile | { problem: string }> {
  const bytes = await Bun.file(path).bytes();
  const hashing = hashOf(bytes);
  const loaded = loadImage(bytes);
  if (loaded.kind === "unsupported") return { problem: loaded.reason };
  const debug = await readAllDebugInfo(path, loaded.image, loaded.bytes);
  const decoder = await openDecoder();
  const hash = await hashing;
  const image = openImage(decoder, loaded.image, debug, loaded.bytes, {
    edits: openEdits(folders, hash),
    libc: loaded.image.imports.length > 0 ? await readLibc() : null,
  });
  const isLarge = image.code.size >= MIN_CODE;
  const saved = isLarge ? readAnalysis(folders.cache, hash) : null;
  if (saved) restoreAnalysis(image, saved);
  if (isLarge) image.codeTexts.restore(() => readTexts(folders.cache, hash));
  return {
    hash, image,
    diagnostics: [...loaded.image.diagnostics, ...debug.diagnostics],
    saveAnalysis: () => keep(async () => {
      const result = saved || !isLarge ? null : analysisOf(image);
      if (result) await writeAnalysis(folders.cache, hash, result);
    }),
    saveTexts: () => keep(async () => {
      if (isLarge && image.codeTexts.isNew) await writeTexts(folders.cache, hash, image.codeTexts.all());
    }),
  };
}

async function keep(write: () => Promise<void>): Promise<string | null> {
  try {
    await write();
    return null;
  } catch (error) {
    return `the analysis cannot be saved: ${(error as Error).message}`;
  }
}

/** The edits of a file, without opening it. */
export const readEdits = async (path: string, folders: Folders) => openEdits(folders, await hashOf(await Bun.file(path).bytes()));

const openEdits = (folders: Folders, hash: string) => new Edits(new EditFile(join(folders.data, `${hash}.db`)));
