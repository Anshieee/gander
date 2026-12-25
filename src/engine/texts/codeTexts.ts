import type { Code } from "../code/code.ts";
import type { Functions } from "../discovery/functions.ts";
import { type CodeText, findCodeTexts } from "./findCodeTexts.ts";

/** The texts that all the functions compare or write with numbers. To find them takes as long as half of the analysis, so only a search does it. */
export class CodeTexts {
  private found: readonly CodeText[] | null = null;
  private readSaved: () => readonly CodeText[] | null = () => null;
  /** `all` had to look for them. */
  isNew = false;

  constructor(private readonly code: Code, private readonly functions: Functions) {}

  /** In order of address. */
  all(): readonly CodeText[] {
    return (this.found ??= this.readSaved() ?? this.find());
  }

  /** `readSaved` gives what `all` gave for the same file. It runs only when something needs the texts. */
  restore(readSaved: () => readonly CodeText[] | null): void {
    this.readSaved = readSaved;
  }

  private find(): readonly CodeText[] {
    this.isNew = true;
    return [...this.functions]
      .flatMap((entry) => (entry.kind === "code" ? findCodeTexts(this.code, entry) : []))
      .sort((a, b) => (a.address < b.address ? -1 : 1));
  }
}

/**
 * Such as `compares "GET" in any case`, to draw it next to the first instruction. A text that is whole in one instruction is left out,
 * because `lettersIn` shows it. null: there is no other.
 */
export function codeTextsNote(texts: readonly CodeText[]): string | null {
  const notes = (["compare", "write"] as const).flatMap((how) => {
    const wanted = texts.filter((text) => text.how === how && text.parts > 1);
    const quoted = wanted.map(({ text, inAnyCase }) => `${JSON.stringify(text)}${inAnyCase ? " in any case" : ""}`);
    return quoted.length > 0 ? [`${how}s ${quoted.join(" or ")}`] : [];
  });
  return notes.length > 0 ? notes.join("; ") : null;
}
