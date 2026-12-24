import type { Image } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import type { Command } from "./command.ts";

const permissions = ({ read, write, execute }: Image["mappings"][number]["permissions"]) => `${read ? "r" : "-"}${write ? "w" : "-"}${execute ? "x" : "-"}`;

export const imageCommands: Record<string, Command> = {
  info: {
    summary: "What the file is, and what it needs",
    run: ({ image: { architecture, entry, symbols, imports, coverage, details: { elf } } }) => [{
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
    run: ({ image: { mappings } }) => mappings.map((mapping) => ({
      address: hex(mapping.address),
      size: Number(mapping.size),
      permissions: permissions(mapping.permissions),
      fileOffset: mapping.source && hex(mapping.source.offset),
      fileSize: Number(mapping.source?.size ?? 0),
    })),
  },
  sections: {
    summary: "The named ranges of the file",
    run: ({ image: { sections } }) => sections.map(({ name, address, offset, size, hasCode }) => ({
      address: address === null ? null : hex(address), fileOffset: offset === null ? null : hex(offset), size: Number(size), hasCode, name,
    })),
  },
  symbols: {
    summary: "The names that the file gives to addresses",
    run: ({ image: { symbols } }) => symbols.map(({ address, size, kind, binding, table, name }) => ({ address: hex(address), size: Number(size), kind, binding, table, name })),
  },
  imports: {
    summary: "What the file takes from other libraries",
    run: ({ image: { imports } }) => imports.map(({ name, kind, optional, from, slots }) => ({
      name, kind, optional,
      library: from.kind === "named" ? from.library : null,
      version: from.kind === "named" ? from.version : null,
      slots: slots.map(hex),
    })),
  },
  hints: {
    summary: "Where the file says that functions start",
    run: ({ image: { functionHints } }) => functionHints.map(({ address, origin }) => ({ address: hex(address), origin })),
  },
  coverage: {
    summary: "What gander knows about each byte of the file",
    run: ({ image: { coverage } }) => coverage.map(({ offset, size, kind, what }) => ({ fileOffset: hex(offset), size: Number(size), kind, what })),
  },
};
