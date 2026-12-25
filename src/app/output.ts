/** What a command prints: as JSON, or as one line of text for each row. */
export type Row = Record<string, string | number | boolean | null | readonly string[]>;

/** An array, or something that only makes the rows that are printed. */
export interface Rows { length: number; slice(start: number, end: number): readonly Row[] }

/** Longer cells, such as the names of C++ templates, move only their own row. */
const MAX_WIDTH = 60;

/** Text with the end of a line would break the table, and nobody sees the spaces at its ends. */
const oneLine = (text: string) => (/[\n\r\t]|^ | $|^$/.test(text) ? JSON.stringify(text) : text);

export function toText(rows: readonly Row[]): string {
  const cells = rows.map((row) => Object.values(row).map((value) => (value === null ? "-" : typeof value === "string" ? oneLine(value) : String(value))));
  const header = Object.keys(rows[0] ?? {});
  const widths = header.map((title, i) => cells.reduce((width, row) => Math.max(width, Math.min(MAX_WIDTH, row[i]!.length)), title.length));
  return [header, ...cells].map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

/** One row reads better from top to bottom. */
export function toList(row: Row): string {
  return Object.entries(row).map(([title, value]) => {
    if (Array.isArray(value) && value.length > 1) return [title, ...value.map((line) => `  ${line}`)].join("\n");
    return `${title.padEnd(14)}${value === null || (Array.isArray(value) && value.length === 0) ? "-" : value}`;
  }).join("\n");
}
