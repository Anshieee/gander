import { openDecoder } from "../../decoder/index.ts";
import { createListing, type DiscoveredFunction, findFunction, type ListingRow, openImage, type OpenImage, type Reference } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { Command, Input, Problem } from "./command.ts";

const open = async ({ image, bytes }: Input) => openImage(await openDecoder(), image, bytes);

export const codeCommands: Record<string, Command> = {
  functions: {
    summary: "The functions that gander found",
    run: async (input) => {
      const opened = await open(input);
      return opened.functions.map((entry) => ({
        address: hex(entry.address),
        name: opened.names.ofFunction(entry.address),
        kind: entry.kind,
        size: entry.kind === "code" ? entry.ranges.reduce((sum, { size }) => sum + size, 0) : entry.size,
        calls: entry.kind === "code" ? entry.calls.length : 0,
        switches: entry.kind === "code" ? entry.switches.length : 0,
        computedJumps: entry.kind === "code" ? entry.computedJumps.length : 0,
      }));
    },
  },
  switches: {
    summary: "The jumps through tables, with the target of each case",
    run: async (input) => {
      const { functions, names } = await open(input);
      return functions.flatMap((entry) => (entry.kind === "code" ? entry.switches : []).map(({ from, table, size, targets }) => ({
        from: hex(from),
        function: names.ofFunction(entry.address),
        table: hex(table),
        size,
        cases: targets.length,
        targets: targets.map(hex),
      })));
    },
  },
  listing: {
    summary: "The code of a function, by name or by an address in it",
    args: "<function>",
    run: async (input) => {
      const opened = await open(input);
      const found = findByText(opened, input.args[0]);
      if ("problem" in found) return found;
      if (found.kind === "importStub") return { problem: `${input.args[0]} is a stub that jumps to the import ${found.import.name}` };
      return createListing(opened, found).map(describeRow);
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
