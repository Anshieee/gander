import { type Address, address, hex } from "../../shared/index.ts";
import { decodeText, describeAddress, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { Emulation, EmulationStop } from "./emulation.ts";
import { integerOf, readInteger } from "./integers.ts";
import { argumentIndex, HEAP, importIndex, RETURN, STACK, STACK_SIZE, THREAD } from "./layout.ts";

/** What a number means when it is an address: `main+0x12`, `argument 1+0x4` or `stack`. null: it is only a number. */
export function meaningOf(open: OpenImage, emulation: Emulation, value: bigint): string | null {
  const inImage = emulation.toImage(value);
  if (inImage !== null) {
    const start = open.functions.startOf(inImage);
    if (start === null) return referenceText(describeAddress(open, inImage));
    return `${open.names.ofFunction(start)}${offsetText(inImage - start)}`;
  }
  const given = emulation.memory.find(({ index }) => index === argumentIndex(value));
  if (given) return `argument ${given.index + 1}${offsetText(value - given.at)}`;
  if (value === RETURN) return "the caller";
  if (value >= STACK && value < STACK + STACK_SIZE) return "stack";
  if (value >= HEAP && value < THREAD) return "malloc";
  const index = importIndex(address(value));
  return index === null ? null : `import ${open.image.imports[index]?.name ?? "?"}`;
}

/** A number, and what it means. The name of something is enough, but a place in the stack or of malloc needs its address. */
export function addressText(open: OpenImage, emulation: Emulation, value: bigint): string {
  const meaning = meaningOf(open, emulation, value);
  return meaning === null ? hex(value) : meaning === "stack" || meaning === "malloc" ? `${hex(value)} (${meaning})` : meaning;
}

export const offsetText = (offset: bigint) => (offset === 0n ? "" : offset < 0n ? `-${hex(-offset)}` : `+${hex(offset)}`);

/** The text of the zero-terminated bytes. null: they are not text. */
export function textIn(bytes: Uint8Array): string | null {
  const end = bytes.findLastIndex((byte) => byte !== 0) + 1;
  return end > 0 ? decodeText(bytes.subarray(0, end)) : null;
}

/** The instruction where the function is, or the call to the import that stopped it. null: it is not in the image. */
export async function findPlace(open: OpenImage, emulation: Emulation, at: bigint, stack: bigint): Promise<Address | null> {
  if (importIndex(address(at)) === null) return emulation.toImage(at);
  const next = emulation.toImage(await readInteger(emulation.target, address(stack)));
  const start = next === null ? null : open.functions.startOf(address(next - 1n)); // a call can be the last instruction
  const entry = start === null ? null : open.functions.at(start);
  if (entry?.kind !== "code") return next;
  const { code } = open;
  return entry.calls.find(({ from }) => from + BigInt(code.block(code.positionOf(from)!)[0]!.size) === next)?.from ?? next;
}

export function stopText(open: OpenImage, emulation: Emulation, stop: EmulationStop): string {
  const text = (value: bigint) => addressText(open, emulation, value);
  const who = "by" in stop && stop.by ? stop.by : "it";
  switch (stop.kind) {
    case "returned": return "it returned";
    case "import": return stop.how === "call" ? `it calls the import ${stop.import.name}` : `it uses the import ${stop.import.name}`;
    case "badAccess": return stop.how === "execute" ? `it jumps to ${text(stop.address)}, which has no code` : `${who} ${stop.how}s ${text(stop.address)}, and it cannot`;
    case "writtenAfter": return `${stop.by} finds that ${afterText(text(stop.address), stop.size)}`;
    case "division": return "it divides by zero, or the result does not fit";
    case "interrupted": return "it was stopped while it ran";
    case "systemCall": return "it makes a system call";
    case "notInstruction": return "there is no instruction here";
    case "notSupported": return "the emulator does not know this instruction";
    case "step": case "breakpoint": return "it is paused";
    case "signal": return `signal ${stop.signal}`;
  }
}

/** `at`: the first byte that the function wrote after memory of malloc. */
export const afterText = (at: string, size: bigint) => `it wrote ${at}, after the ${size} bytes that malloc gave`;

export const registerValue = (registers: ReadonlyMap<string, Uint8Array>, name: string): bigint => integerOf(registers.get(name)!);
