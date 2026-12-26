import { existsSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { keyOfCorrections } from "../corrections/corrections.ts";
import { EditFile } from "../edits/editFile.ts";
import { Edits } from "../edits/edits.ts";
import { type OpenImage, openImage, restoreAnalysis } from "../openImage.ts";
import { readAnalysis } from "../storage/analysisFile.ts";
import type { Folders } from "../storage/folders.ts";
import { editsOf } from "./project.ts";

/** A program that is built again takes the place of the old one, so the project keeps what `gander project update` compares. */
const pathOf = (folder: string, hash: string) => join(folder, "versions", `${hash}.zst`);

/** Keeps a file, without its debug information, which can be most of it. It changes `bytes`. */
export async function keepVersion(folder: string, hash: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const path = pathOf(folder, hash);
  if (existsSync(path)) return;
  const loaded = loadImage(bytes);
  // gander links an object file, and then the sections are not where the file has them.
  if (loaded.kind !== "unsupported" && loaded.bytes === bytes) for (const { offset, size } of loaded.image.debugSections) bytes.fill(0, Number(offset), Number(offset + size));
  await mkdir(join(folder, "versions"), { recursive: true });
  const temporary = `${path}.${process.pid}`; // another gander can read it, and a link would go out of the project
  await Bun.write(temporary, await Bun.zstdCompress(bytes));
  await rename(temporary, path);
}

/** Opens a version with its edits and all its functions. `isCorrected`: the analysis uses the corrections. null: the project has no copy that gander can read. */
export async function openVersion(folder: string, hash: string, { cache }: Folders, isCorrected = true): Promise<OpenImage | null> {
  const path = pathOf(folder, hash);
  if (!existsSync(path)) return null;
  const bytes = await Bun.zstdDecompress(await Bun.file(path).bytes()).catch(() => null); // the project can come from another person
  const loaded = bytes && loadImage(new Uint8Array(bytes));
  if (!loaded || loaded.kind === "unsupported") return null;
  const image = { ...loaded.image, debugSections: [] };
  const open = openImage(await openDecoder(), image, await readDebugInfo(image, loaded.bytes), loaded.bytes, isCorrected ? { edits: new Edits(new EditFile(editsOf(folder), hash)) } : {});
  const analysis = readAnalysis(cache, hash, keyOfCorrections(open.edits.corrections));
  if (analysis) restoreAnalysis(open, analysis);
  for (const _ of open.functions.discover());
  return open;
}
