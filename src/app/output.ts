type Json = string | number | boolean | null | readonly Json[] | { readonly [name: string]: Json };

/** Something with parts inside a row, such as a call with its place and its address. JSON has the parts, and the text has one short line. */
export class Item {
  constructor(private readonly parts: Json, private readonly text: string) {}
  toJSON(): Json { return this.parts; }
  toString(): string { return this.text; }
}

type Value = string | number | boolean | null | Item | readonly (string | Item)[];

/** What a command prints: as JSON, or as one line of text for each row. */
export type Row = Record<string, Value>;

/**
 * An array, or something that only makes the rows that are printed. `length`: null when nobody counted them. `usual`: how many are
 * printed without a limit. Without it, all of them. `ifEmpty`: what to say when there are none.
 */
export interface Rows { length: number | null; usual?: number; ifEmpty?: string; slice(start: number, end: number): readonly Row[] }

/** One thing with a long part, such as the code of a function. `length` and the range are about the lines of that part, `usual` is how many are printed without a limit. `short`: the other lists that can be long, which the text cuts. */
export interface Report { length: number; usual?: number; short?: readonly string[]; report(start: number, end: number): Row }

/** What a file says can have letters that move the cursor or change the terminal. */
export const forTerminal = (text: string) => text.replace(/[^\P{Cc}\n\t]/gu, (letter) => `\\x${letter.charCodeAt(0).toString(16).padStart(2, "0")}`);

/** Longer cells, such as the names of C++ templates, move only their own row. */
const MAX_WIDTH = 60;

/** Text with the end of a line would break the table, and nobody sees the spaces at its ends. */
const oneLine = (text: string) => (/[\n\r\t]|^ | $|^$/.test(text) ? JSON.stringify(text) : text);

const isEmpty = (value: Value | undefined) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);

const cellText = (value: Value | undefined) => cut(forTerminal(isEmpty(value) ? "-" : typeof value === "string" ? oneLine(value) : Array.isArray(value) ? value.map((each) => oneLine(String(each))).join(", ") : String(value)));

/** Some strings have thousands of letters. JSON has all of them. */
const MAX_LETTERS = 300;
const cut = (text: string) => (text.length <= MAX_LETTERS ? text : `${text.slice(0, MAX_LETTERS)}... (${text.length} letters. --json has all)`);

/** A table. A column that is empty in all the rows is not there. */
export function toText(rows: readonly Row[]): string {
  const header = Object.keys(rows[0] ?? {}).filter((title) => rows.some((row) => !isEmpty(row[title])));
  const cells = rows.map((row) => header.map((title) => cellText(row[title])));
  const widths = header.map((title, i) => cells.reduce((width, row) => Math.max(width, Math.min(MAX_WIDTH, row[i]!.length)), title.length));
  return [header, ...cells].map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

const MAX_LINES = 40;

/** One row reads better from top to bottom. What is empty is not there. */
export function toList(row: Row, short: readonly string[] = []): string {
  return Object.entries(row).filter(([, value]) => !isEmpty(value)).map(([title, value]) => {
    if (Array.isArray(value) && value.length > 1) {
      const lines = short.includes(title) && value.length > MAX_LINES ? [...value.slice(0, MAX_LINES), `(${value.length - MAX_LINES} more. --json has all)`] : value;
      return [title, ...lines.map((line) => `  ${line}`)].join("\n");
    }
    return `${title.padEnd(14)}${value}`;
  }).join("\n");
}
