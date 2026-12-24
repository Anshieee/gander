import type { InstructionText } from "../../decoder/index.ts";
import type { SourceLine } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { DiscoveredFunction } from "../discovery/function.ts";
import { numberReference } from "../discovery/numberReference.ts";
import type { OpenImage } from "../openImage.ts";
import { type Block, findBlocks } from "./blocks.ts";
import { readFunction } from "./instructions.ts";
import { describeAddress, type Reference } from "./reference.ts";

export type ListingRow =
  | {
    kind: "instruction"; address: Address; bytes: Uint8Array<ArrayBuffer>; text: InstructionText;
    /** The block that has the instruction. */
    block: Block;
    /** Where a jump or a call goes, when the instruction itself has the address. */
    target: Address | null;
    reference: Reference | null; source: SourceLine | null;
  }
  /** Bytes inside the function that no known path reaches: data, padding, or code after a computed jump. */
  | { kind: "gap"; address: Address; size: number };

export function createListing(open: OpenImage, entry: DiscoveredFunction): ListingRow[] {
  const { code, debug } = open;
  const jumps = new Map(entry.kind === "code" ? entry.switches.map((through) => [through.from, through]) : []);
  const blocks = findBlocks(code, entry).values();
  let block: Block | undefined;

  return Array.from(readFunction(code, entry), (piece): ListingRow => {
    if (piece.kind === "gap") return { kind: "gap", address: code.addressOf(piece.position), size: piece.size };
    const { offset, size, flow } = piece.instruction;
    const address = code.addressOf(offset);
    if (!block || address > block.last) block = blocks.next().value!;
    const through = jumps.get(address);
    const target = "to" in flow ? flow.to : null;
    const pointsTo = target ?? piece.instruction.memory ?? numberReference(piece.instruction, code, open.memory);
    return {
      kind: "instruction", address, block,
      bytes: code.bytes(offset, size).slice(), // apart from the file, because a row can go to another thread
      text: code.text(offset),
      target,
      reference: through ? { kind: "switch", switch: through } : pointsTo === null ? null : describeAddress(open, pointsTo),
      source: debug.lines.at(address),
    };
  });
}
