import { createListing, type DiscoveredFunction, findFunction, type ListingRow, type OpenImage, type Reference } from "../../engine/index.ts";
import type { SourceLine } from "../../loaders/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { CodeCommand, Problem } from "./command.ts";

export const codeCommands: Record<string, CodeCommand> = {
  functions: {
    needs: "code",
    summary: "The functions that gander found",
    run: (opened) => {
      const declared = new Map(opened.debug.functions.map((entry) => [entry.ranges[0]!.start, entry.declared]));
      return opened.functions.map((entry) => ({
        address: hex(entry.address),
        name: opened.names.ofFunction(entry.address),
        kind: entry.kind,
        size: entry.kind === "code" ? entry.ranges.reduce((sum, { size }) => sum + size, 0) : entry.size,
        calls: entry.kind === "code" ? entry.calls.length : 0,
        switches: entry.kind === "code" ? entry.switches.length : 0,
        computedJumps: entry.kind === "code" ? entry.computedJumps.length : 0,
        source: describeLine(declared.get(entry.address) ?? null),
      }));
    },
  },
  switches: {
    needs: "code",
    summary: "The jumps through tables, with the target of each case",
    run: ({ functions, names }) =>
      functions.flatMap((entry) => (entry.kind === "code" ? entry.switches : []).map(({ from, table, size, targets }) => ({
        from: hex(from),
        function: names.ofFunction(entry.address),
        table: hex(table),
        size,
        cases: targets.length,
        targets: targets.map(hex),
      }))),
  },
  listing: {
    needs: "code",
    summary: "The code of a function, by name or by an address in it",
    args: "<function>",
    run: (opened, args) => {
      const found = findByText(opened, args[0]);
      if ("problem" in found) return found;
      if (found.kind === "importStub") return { problem: `${args[0]} is a stub that jumps to the import ${found.import.name}` };
      return createListing(opened, found).map((row) => ({ ...describeRow(row), source: describeLine(row.kind === "instruction" ? row.source : null) }));
    },
  },
};

function findByText({ names, functions }: OpenImage, text: string | undefined): DiscoveredFunction | Problem {
  if (text === undefined) return { problem: "say which function, by name or address" };
  const found = names.find(text).flatMap((address) => findContaining(functions, address) ?? []);
  if (found.length > 1) return { problem: `${text} can be ${found.map(({ address }) => hex(address)).join(", ")}` };
  return found[0] ?? { problem: `there is no function ${text}` };
}

function findContaining(functions: OpenImage["functions"], address: Address): DiscoveredFunction | undefined {
  const found = findFunction(functions, address);
  if (!found) return undefined;
  const ranges = found.kind === "code" ? found.ranges : [found];
  return ranges.some((range) => address >= range.address && address < range.address + BigInt(range.size)) ? found : undefined;
}

function describeRow(row: ListingRow) {
  if (row.kind === "gap") return { address: hex(row.address), bytes: "", instruction: `(${row.size} bytes not reached)`, reference: "" };
  const { mnemonic, operands } = row.text;
  return { address: hex(row.address), bytes: row.bytes.toHex(), instruction: `${mnemonic} ${operands}`.trim(), reference: row.reference ? describeReference(row.reference) : "" };
}

const describeLine = (line: SourceLine | null) => (line ? `${line.file}:${line.line}` : null);

function describeReference(reference: Reference): string {
  switch (reference.kind) {
    case "import": return `import ${reference.import.name}`;
    case "function": return reference.name;
    case "symbol": return reference.name;
    case "string": return JSON.stringify(reference.text);
    case "address": return hex(reference.address);
    case "switch": return `switch with ${reference.switch.targets.length} cases${reference.switch.size === "inferred" ? " (inferred)" : ""}`;
  }
}
