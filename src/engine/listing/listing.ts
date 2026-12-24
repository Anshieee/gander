import type { InstructionText } from "../../decoder/index.ts";
import type { SourceLine } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { DiscoveredFunction } from "../discovery/function.ts";
import type { OpenImage } from "../openImage.ts";
import { findReference, type Reference } from "./reference.ts";

export type ListingRow =
  | {
    kind: "instruction"; address: Address; bytes: Uint8Array<ArrayBuffer>; text: InstructionText;
    /** Where a jump or a call goes, when the instruction itself has the address. */
    target: Address | null;
    reference: Reference | null; source: SourceLine | null;
  }
  /** Bytes inside the function that no known path reaches: data, padding, or code after a computed jump. */
  | { kind: "gap"; address: Address; size: number };

export function createListing(open: OpenImage, entry: DiscoveredFunction): ListingRow[] {
  const { code, image, debug } = open;
  const { ranges, switches } = entry.kind === "code" ? entry : { ranges: [entry], switches: [] };
  const slots = new Map(image.imports.flatMap((entry) => entry.slots.map((slot) => [slot, entry] as const)));
  const jumps = new Map(switches.map((entry) => [code.positionOf(entry.from), entry]));
  const rows: ListingRow[] = [];
  let previousEnd: number | null = null;
  for (const range of ranges) {
    let position = code.positionOf(range.address)!;
    if (previousEnd !== null) rows.push({ kind: "gap", address: code.addressOf(previousEnd), size: position - previousEnd });
    const end = position + range.size;
    while (position < end) {
      for (const instruction of code.block(position)) {
        if (position >= end) break;
        const { offset, size, flow } = instruction;
        if (flow.kind === "invalid") {
          // Two paths read the same bytes in different ways. The rows follow the first one.
          rows.push({ kind: "gap", address: code.addressOf(offset), size: end - offset });
          position = end;
          break;
        }
        const through = jumps.get(offset);
        rows.push({
          kind: "instruction",
          address: code.addressOf(offset),
          bytes: code.bytes(offset, size).slice(), // apart from the file, because a row can go to another thread
          text: code.text(offset),
          target: "to" in flow ? flow.to : null,
          reference: through ? { kind: "switch", switch: through } : findReference(instruction, open, slots),
          source: debug.lines.at(code.addressOf(offset)),
        });
        position = offset + size;
      }
    }
    previousEnd = end;
  }
  return rows;
}
