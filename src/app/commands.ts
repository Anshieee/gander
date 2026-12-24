import type { Image } from "../loaders/index.ts";
import { hex } from "../shared/index.ts";

/** What a command prints: as JSON, or as one line of text for each row. */
type Row = Record<string, string | number | boolean | null | readonly string[]>;
interface Command { summary: string; run(image: Image): Row[] }

const permissions = ({ read, write, execute }: Image["mappings"][number]["permissions"]) => `${read ? "r" : "-"}${write ? "w" : "-"}${execute ? "x" : "-"}`;

export const COMMANDS: Record<string, Command> = {
  info: {
    summary: "What the file is, and what it needs",
    run: ({ architecture, entry, symbols, imports, coverage, details: { elf } }) => [{
      format: "elf",
      type: elf.type,
      architecture,
      entry: entry === null ? null : hex(entry),
      interpreter: elf.interpreter,
      needed: elf.needed,
      soname: elf.soname,
      buildId: elf.buildId,
      symbols: symbols.length,
      imports: imports.length,
      unknownBytes: coverage.reduce((sum, { kind, size }) => sum + (kind === "unknown" ? Number(size) : 0), 0),
    }],
  },
  mappings: {
    summary: "What is in memory, and where it comes from",
    run: ({ mappings }) => mappings.map((mapping) => ({
      address: hex(mapping.address),
      size: Number(mapping.size),
      permissions: permissions(mapping.permissions),
      fileOffset: mapping.source && hex(mapping.source.offset),
      fileSize: Number(mapping.source?.size ?? 0),
    })),
  },
  sections: {
    summary: "The named ranges of the file",
    run: ({ sections }) => sections.map(({ name, address, offset, size }) => ({
      address: address === null ? null : hex(address), fileOffset: offset === null ? null : hex(offset), size: Number(size), name,
    })),
  },
  symbols: {
    summary: "The names that the file gives to addresses",
    run: ({ symbols }) => symbols.map(({ address, size, kind, binding, table, name }) => ({ address: hex(address), size: Number(size), kind, binding, table, name })),
  },
  imports: {
    summary: "What the file takes from other libraries",
    run: ({ imports }) => imports.map(({ name, kind, optional, from, slots }) => ({
      name, kind, optional,
      library: from.kind === "named" ? from.library : null,
      version: from.kind === "named" ? from.version : null,
      slots: slots.map(hex),
    })),
  },
  hints: {
    summary: "Where the file says that functions start",
    run: ({ functionHints }) => functionHints.map(({ address, origin }) => ({ address: hex(address), origin })),
  },
  coverage: {
    summary: "What gander knows about each byte of the file",
    run: ({ coverage }) => coverage.map(({ offset, size, kind, what }) => ({ fileOffset: hex(offset), size: Number(size), kind, what })),
  },
};

export function toText(rows: readonly Row[]): string {
  const cells = rows.map((row) => Object.values(row).map((value) => (value === null ? "-" : String(value))));
  const header = Object.keys(rows[0] ?? {});
  const widths = header.map((title, i) => cells.reduce((width, row) => Math.max(width, row[i]!.length), title.length));
  return [header, ...cells].map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

/** One row reads better from top to bottom. */
export function toList(row: Row): string {
  return Object.entries(row).map(([title, value]) => `${title.padEnd(14)}${value === null ? "-" : Array.isArray(value) ? value.join(", ") : value}`).join("\n");
}
