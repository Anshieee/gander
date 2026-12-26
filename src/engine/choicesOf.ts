import type { Decoder } from "../decoder/index.ts";
import { type Address, address } from "../shared/index.ts";
import type { Memory } from "./memory.ts";

const MAX_RESOLVER = 0x400;
const MAX_BLOCKS = 64;

/** All the functions that a resolver of IFUNC can choose: the addresses of code that its instructions have. */
export function choicesOf(decoder: Decoder, memory: Memory, resolver: Address): Address[] {
  const bytes = memory.read(resolver, MAX_RESOLVER);
  const code = decoder.load(resolver, bytes);
  const found = new Set<Address>();
  const seen = new Set<number>();
  const next = [0];
  while (next.length > 0 && seen.size < MAX_BLOCKS) {
    const offset = next.pop()!;
    if (offset < 0 || offset >= bytes.length || seen.has(offset)) continue;
    seen.add(offset);
    const block = code.block(offset);
    for (const { operation, flow } of block) {
      if ((flow.kind === "jump" || flow.kind === "conditionalJump") && flow.to !== null) next.push(Number(flow.to - resolver));
      if (operation.kind !== "address" || operation.of.base !== null || operation.of.index !== null) continue;
      const at = address(operation.of.displacement);
      if (memory.mappingOf(at)?.permissions.execute) found.add(at);
    }
    const last = block.at(-1);
    if (last?.flow.kind === "next") next.push(last.offset + last.size); // a long block comes in parts
  }
  return [...found];
}
