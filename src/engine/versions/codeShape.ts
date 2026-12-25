import type { Instruction } from "../../decoder/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { readFunction } from "../listing/instructions.ts";
import { readString } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { Address } from "../../shared/index.ts";

/** An address outside of the function that an instruction uses. `index`: which instruction. */
export interface OuterReference { index: number; to: Address }

/** The code of a function without what changes when the linker moves things. */
export interface CodeShape {
  /** Where each instruction starts, as `Code` counts. */
  positions: readonly number[];
  /** A hash of each instruction, without the addresses outside of the function. The text of a string and the name of an import count. */
  hashes: Uint32Array;
  references: readonly OuterReference[];
  /** The same for two functions with the same instructions. */
  key: string;
}

const PRIME = 0x01000193;
export const mix = (hash: number, value: number) => Math.imul(hash ^ value, PRIME);

export function shapeOf(open: OpenImage, entry: CodeFunction): CodeShape {
  const { code } = open;
  const positions: number[] = [];
  const hashes: number[] = [];
  const references: OuterReference[] = [];
  const isInside = (at: Address) => entry.ranges.some(({ address, size }) => at >= address && at < address + BigInt(size));
  const inner: [index: number, to: number][] = [];
  let [low, high] = [0x811c9dc5, 0x9747b28c];
  for (const piece of readFunction(code, entry)) {
    if (piece.kind !== "instruction") continue;
    const { instruction } = piece;
    const target = targetOf(open, instruction);
    const isOuter = target !== null && !isInside(target);
    const isJump = target !== null && "to" in instruction.flow; // a jump inside has another distance when the code between changes
    const bytes = code.bytes(instruction.offset, instruction.size);
    const [from, to] = isOuter || isJump ? fieldOf(code.addressOf(instruction.offset), bytes, target) : [0, 0];
    let hash = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) if (i < from || i >= to) hash = mix(hash, bytes[i]!);
    if (isOuter) {
      hash = mix(hash, textHash(contentOf(open, target)));
      references.push({ index: positions.length, to: target });
    }
    if (isJump && !isOuter) inner.push([positions.length, code.positionOf(target)!]);
    positions.push(instruction.offset);
    hashes.push(hash >>> 0);
    low = mix(low, hash);
    high = mix(high ^ (high >>> 13), hash ^ positions.length);
  }
  const indexes = new Map(positions.map((position, i) => [position, i]));
  for (const [from, to] of inner) {
    low = mix(low, (indexes.get(to) ?? -1) - from);
    high = mix(high ^ (high >>> 13), low);
  }
  return { positions, hashes: Uint32Array.from(hashes), references, key: `${positions.length} ${low >>> 0} ${high >>> 0}` };
}

/** How many instructions a run has. Shorter ones are the same in many functions. */
export const RUN = 4;

/** The address in an instruction. A number is only one when the image never moves. */
function targetOf({ memory }: OpenImage, { flow, memory: used, operation, access }: Instruction): Address | null {
  if ("to" in flow && flow.to !== null) return flow.to;
  if (used !== null) return used;
  if (!memory.fixedAddress) return null;
  const number = operation.kind === "address" ? operation.of.displacement : access?.displacement ?? null;
  return number !== null && number > 0n && memory.mappingOf(number as Address) ? (number as Address) : null;
}

/** The bytes of an instruction that say where the target is: 4 or 1 for a distance from its end, and 4 or 8 for an address. */
function fieldOf(at: Address, bytes: Uint8Array, target: Address): [from: number, to: number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const distance = target - at - BigInt(bytes.length);
  for (let i = bytes.length - 4; i > 0; i--) if (BigInt(view.getInt32(i, true)) === distance || BigInt(view.getUint32(i, true)) === target || BigInt.asUintN(64, BigInt(view.getInt32(i, true))) === target) return [i, i + 4];
  if (bytes.length > 8 && view.getBigUint64(bytes.length - 8, true) === target) return [bytes.length - 8, bytes.length];
  return [1, bytes.length]; // a short jump, which can become a long one
}

/** What stays the same when the target moves. */
function contentOf(open: OpenImage, at: Address): string {
  const real = open.functions.realStart(at);
  const imported = open.functions.importInSlot(real) ?? open.functions.importAt(real);
  if (imported) return `import ${imported.name}`;
  const text = open.code.isData(at) ? readString(open, at, 4) : null;
  return text === null ? "" : `text ${text}`;
}

function textHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = mix(hash, text.charCodeAt(i));
  return hash;
}
