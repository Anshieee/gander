import { readFileSync } from "node:fs";
import { join } from "node:path";
import { address } from "../../shared/index.ts";
import type { CodeText } from "../texts/findCodeTexts.ts";
import { ANALYSIS_VERSION } from "./analysisFile.ts";
import { replaceFile } from "./replaceFile.ts";

/** Change it when `findCodeTexts` finds something else for the same functions. */
const TEXTS_VERSION = 1;
const VERSION = `${ANALYSIS_VERSION}.${TEXTS_VERSION}`;

type SavedText = [address: string, text: string, how: CodeText["how"], inAnyCase: boolean, parts: number];
interface TextsFile { version: string; texts: SavedText[] }

const pathOf = (folder: string, hash: string) => join(folder, `${hash}.texts`);

/** The texts in the code of the file with a hash. null: they are not saved, or another version of gander wrote them. */
export function readTexts(folder: string, hash: string): CodeText[] | null {
  try {
    const { version, texts } = JSON.parse(readFileSync(pathOf(folder, hash), "utf8")) as TextsFile;
    return version === VERSION ? texts.map(([at, text, how, inAnyCase, parts]) => ({ address: address(BigInt(at)), text, how, inAnyCase, parts })) : null;
  } catch {
    return null;
  }
}

export const writeTexts = (folder: string, hash: string, texts: readonly CodeText[]): Promise<void> => replaceFile(pathOf(folder, hash), JSON.stringify({
  version: VERSION, texts: texts.map(({ address, text, how, inAnyCase, parts }) => [String(address), text, how, inAnyCase, parts]),
} satisfies TextsFile));
