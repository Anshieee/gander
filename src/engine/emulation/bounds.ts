import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Emulation } from "./emulation.ts";
import { argumentIndex } from "./layout.ts";

/** Where an address is for the memory that it should be in: `right after the 5 bytes that malloc gave`. null: it is not near any. */
export async function boundsText(open: OpenImage, emulation: Emulation, at: Address): Promise<string | null> {
  const given = emulation.memory.find(({ index }) => index === argumentIndex(at));
  if (given) return `and argument ${given.index + 1} has ${countText(BigInt(given.bytes.length))}`;
  const block = await emulation.target.emulator.blockAt(at);
  if (!block) return null;
  const what = `the ${countText(block.size)} that malloc gave`;
  if (at < block.at) return `${countText(block.at - at)} before ${what}`;
  const after = at - block.at - block.size;
  if (after < 0n) return block.isFree ? `in ${countText(block.size)} that are free already` : null;
  return `${after === 0n ? "right" : countText(after)} after ${what}${block.isFree ? " and that are free already" : ""}`;
}

const countText = (count: bigint) => `${count} byte${count === 1n ? "" : "s"}`;
