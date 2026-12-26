import { address } from "../../shared/index.ts";
import type { CodeText } from "../texts/findCodeTexts.ts";
import { cachePath, versionWith } from "./analysisFile.ts";
import { readFlatFile, writeFlatFile } from "./flatFile.ts";

/** Change it when `findCodeTexts` finds something else for the same functions. */
const TEXTS_VERSION = 1;
const versionFor = (corrections: string) => `${versionWith(corrections)}.${TEXTS_VERSION}`;

type SavedText = [address: string, text: string, how: CodeText["how"], inAnyCase: boolean, parts: number];

/** The texts in the code of the file with a hash. null: they are not saved, or another version of gander wrote them. */
export function readTexts(folder: string, hash: string, corrections = ""): CodeText[] | null {
  const parts = readFlatFile<"json">(cachePath(folder, hash, corrections, "texts"), versionFor(corrections));
  if (!parts) return null;
  const texts = JSON.parse(new TextDecoder().decode(parts.json)) as SavedText[];
  return texts.map(([at, text, how, inAnyCase, parts]) => ({ address: address(BigInt(at)), text, how, inAnyCase, parts }));
}

export function writeTexts(folder: string, hash: string, texts: readonly CodeText[], corrections = ""): Promise<void> {
  const saved = texts.map(({ address, text, how, inAnyCase, parts }): SavedText => [String(address), text, how, inAnyCase, parts]);
  return writeFlatFile(cachePath(folder, hash, corrections, "texts"), versionFor(corrections), { json: new TextEncoder().encode(JSON.stringify(saved)) });
}
