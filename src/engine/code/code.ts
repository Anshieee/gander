import type { Decoder, Instruction, InstructionText, LoadedCode } from "../../decoder/index.ts";
import type { Mapping } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";

interface Region { start: Address; end: bigint; first: number; loaded: LoadedCode; bytes: Uint8Array }

/**
 * All the code of an image. A position counts bytes from the first byte of code, so it is a small
 * number even when the addresses are not. The analysis works with positions.
 */
export class Code {
  readonly size: number;
  private readonly regions: Region[] = [];

  constructor(decoder: Decoder, mappings: readonly Mapping[], bytes: Uint8Array) {
    let first = 0;
    for (const { address: start, source, permissions } of mappings) {
      if (!permissions.execute || !source) continue;
      const code = bytes.subarray(Number(source.offset), Number(source.offset + source.size));
      this.regions.push({ start, end: start + source.size, first, loaded: decoder.load(start, code), bytes: code });
      first += code.length;
    }
    this.size = first;
  }

  /** null: there is no code at this address. */
  positionOf(at: Address): number | null {
    for (const { start, end, first } of this.regions) if (at >= start && at < end) return first + Number(at - start);
    return null;
  }

  addressOf(position: number): Address {
    const { start, first } = this.regionOf(position);
    return address(start + BigInt(position - first));
  }

  /** The end of the range of addresses that a position is in. */
  regionEnd(position: number): number {
    const { first, bytes } = this.regionOf(position);
    return first + bytes.length;
  }

  /** Like `LoadedCode.block`, with positions as offsets. */
  block(position: number): Instruction[] {
    const { first, loaded } = this.regionOf(position);
    const instructions = loaded.block(position - first);
    for (const instruction of instructions) instruction.offset += first;
    return instructions;
  }

  text(position: number): InstructionText {
    const { first, loaded } = this.regionOf(position);
    return loaded.text(position - first);
  }

  bytes(position: number, size: number): Uint8Array {
    const { first, bytes } = this.regionOf(position);
    return bytes.subarray(position - first, position - first + size);
  }

  private regionOf(position: number): Region {
    return this.regions.findLast(({ first }) => first <= position)!;
  }
}
