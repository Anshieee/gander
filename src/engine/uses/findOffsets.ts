import type { Instruction, Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { readFunction } from "../listing/instructions.ts";
import type { OpenImage } from "../openImage.ts";

const STACK_POINTER = 4;
const FRAME_POINTER = 5;

export const OFFSET_KINDS = ["write", "read", "address", "add"] as const;

/** Code that uses a place at an offset from a register, such as a member of a struct. */
export interface OffsetUse {
  address: Address;
  /** "write": it can read it too, as `inc` does. "address": it computes the address, for example to give it to a function. "add": it adds the offset to a register, which can be the same or only a number. */
  how: (typeof OFFSET_KINDS)[number];
  /** How many bytes it reads or writes. null: none. */
  size: number | null;
}

/** All the code that uses an offset, also when it reads or writes more bytes and the offset is in the middle of them. In order of `OFFSET_KINDS`, and then of address. The stack is left out. */
export function findOffsets({ code, functions }: OpenImage, offset: bigint, isWanted: (start: Address) => boolean = () => true): OffsetUse[] {
  const found = [...functions].flatMap((entry) => (entry.kind === "code" && isWanted(entry.address) ? usesIn(entry) : []));
  const byAddress = new Map(found.map((use) => [use.address, use])); // two functions can share code
  return [...byAddress.values()].sort((a, b) => OFFSET_KINDS.indexOf(a.how) - OFFSET_KINDS.indexOf(b.how) || (a.address < b.address ? -1 : 1));

  function usesIn(entry: CodeFunction): OffsetUse[] {
    const uses: OffsetUse[] = [];
    let hasFrame = false;
    for (const piece of readFunction(code, entry)) {
      if (piece.kind !== "instruction") continue;
      const { operation } = piece.instruction;
      if (operation.kind === "copy" && operation.to === FRAME_POINTER && operation.from === STACK_POINTER) hasFrame = true;
      const use = useOf(piece.instruction, offset, (register) => register === STACK_POINTER || (hasFrame && register === FRAME_POINTER));
      if (use) uses.push({ address: code.addressOf(piece.instruction.offset), ...use });
    }
    return uses;
  }
}

function useOf({ access, operation, writesMemory }: Instruction, offset: bigint, isStack: (register: Register) => boolean): Omit<OffsetUse, "address"> | null {
  if (access && access.base !== null && !isStack(access.base) && offset >= access.displacement && offset < access.displacement + BigInt(access.width)) {
    return { how: writesMemory ? "write" : "read", size: access.width };
  }
  if (operation.kind === "address" && operation.of.base !== null && !isStack(operation.of.base) && operation.of.displacement === offset) return { how: "address", size: null };
  if (operation.kind === "addNumber" && !isStack(operation.register) && operation.number === offset) return { how: "add", size: null };
  return null;
}
