import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { typeText } from "../types/typeText.ts";
import { ValueLines } from "../values/valueLines.ts";
import type { ValueSource, ValueText } from "../values/valueSource.ts";
import { locate } from "./place.ts";
import type { ValuePage, ValueRow } from "./rows.ts";

/** What the screen asks about the value of a variable: the lines around the line `around`, with `columns` letters in each one. `opened`: the parts that are open. */
export interface ValueQuestion { variable: Address; opened: readonly string[]; around: number; margin: number; columns: number }

/** Text of a value with the places that a click goes to. */
export const rowText = (open: OpenImage, text: readonly ValueText[]): ValueRow["text"] =>
  text.map(({ kind, text, to, inRun }) => ({ kind, text, goesTo: to === null ? null : locate(open, to), inRun: inRun ?? null }));

export function valuePage(open: OpenImage, source: ValueSource, { variable, opened, around, margin, columns }: ValueQuestion): Omit<ValuePage, "isLive"> {
  const found = open.variables.at(variable)!;
  const lines = new ValueLines(source, found, opened, columns);
  const first = Math.max(0, Math.min(around, lines.total) - margin);
  return {
    name: found.name,
    declaration: typeText(open.debug.types, found.type, found.name ?? ""),
    first, total: lines.total,
    rows: lines.between(first, first + 2 * margin).map((line) => ({
      ...line, text: rowText(open, line.text),
    })),
  };
}
