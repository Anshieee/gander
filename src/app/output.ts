/** What a command prints: as JSON, or as one line of text for each row. */
export type Row = Record<string, string | number | boolean | null | readonly string[]>;

/** An array, or something that only makes the rows that are printed. */
export interface Rows { length: number; slice(start: number, end: number): readonly Row[] }

/** One thing with a long part, such as the code of a function. `length` and the range are about the lines of that part, and `usual` is how many are printed without a limit. */
export interface Report { length: number; usual: number; report(start: number, end: number): Row }

/** Longer cells, such as the names of C++ templates, move only their own row. */
const MAX_WIDTH = 60;

/** Text with the end of a line would break the table, and nobody sees the spaces at its ends. */
const oneLine = (text: string) => (/[\n\r\t]|^ | $|^$/.test(text) ? JSON.stringify(text) : text);

const isEmpty = (value: Row[string] | undefined) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);

const cellText = (value: Row[string] | undefined) => (isEmpty(value) ? "-" : typeof value === "string" ? oneLine(value) : Array.isArray(value) ? value.map(oneLine).join(", ") : String(value));

/** A table. A column that is empty in all the rows is not there. */
export function toText(rows: readonly Row[]): string {
  const header = Object.keys(rows[0] ?? {}).filter((title) => rows.some((row) => !isEmpty(row[title])));
  const cells = rows.map((row) => header.map((title) => cellText(row[title])));
  const widths = header.map((title, i) => cells.reduce((width, row) => Math.max(width, Math.min(MAX_WIDTH, row[i]!.length)), title.length));
  return [header, ...cells].map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

/** One row reads better from top to bottom. What is empty is not there. */
export function toList(row: Row): string {
  return Object.entries(row).filter(([, value]) => !isEmpty(value)).map(([title, value]) => {
    if (Array.isArray(value) && value.length > 1) return [title, ...value.map((line) => `  ${line}`)].join("\n");
    return `${title.padEnd(14)}${value}`;
  }).join("\n");
}
