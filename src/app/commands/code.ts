import { createListing, type ListingRow, type Reference, signatureText } from "../../engine/index.ts";
import type { SourceLine } from "../../loaders/index.ts";
import { hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { findFunctionByText } from "./findFunction.ts";

export const codeCommands: Record<string, CodeCommand> = {
  functions: {
    needs: "code",
    summary: "The functions that gander found",
    run: ({ functions, names, debugFunctions, debug: { types } }) =>
      functions.map((entry) => {
        const debug = debugFunctions.get(entry.address);
        return {
          address: hex(entry.address),
          name: names.ofFunction(entry.address),
          kind: entry.kind,
          size: entry.kind === "code" ? entry.ranges.reduce((sum, { size }) => sum + size, 0) : entry.size,
          calls: entry.kind === "code" ? entry.calls.length : 0,
          switches: entry.kind === "code" ? entry.switches.length : 0,
          computedJumps: entry.kind === "code" ? entry.computedJumps.length : 0,
          source: debug ? describeLine(debug.declared) : null,
          signature: debug ? signatureText(types, debug) : null,
        };
      }),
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
      const found = findFunctionByText(opened, args[0]);
      if ("problem" in found) return found;
      if (found.kind === "importStub") return { problem: `${args[0]} is a stub that jumps to the import ${found.import.name}` };
      return createListing(opened, found).map((row) => ({ ...describeRow(row), source: describeLine(row.kind === "instruction" ? row.source : null) }));
    },
  },
};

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
