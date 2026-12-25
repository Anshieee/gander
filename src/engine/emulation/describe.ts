import { type Address, address, hex } from "../../shared/index.ts";
import { describeAddress, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import type { Emulation } from "./emulation.ts";
import { readInteger } from "../run/integers.ts";
import { argumentIndex, GOROUTINE, GOROUTINE_SIZE, HEAP, importIndex, RETURN, STACK, STACK_SIZE, THREAD } from "./layout.ts";
import { threadText } from "./threadVariables.ts";

/** What a number means when it is an address: `main+0x12`, `argument 1+0x4` or `stack`. null: it is only a number. */
export function meaningOf(open: OpenImage, emulation: Emulation, value: bigint): string | null {
  const inImage = emulation.toImage(value);
  if (inImage !== null) {
    const start = open.functions.partOf(inImage);
    if (start === null) return referenceText(describeAddress(open, inImage));
    return `${open.names.ofFunction(start)}${offsetText(inImage - start)}`;
  }
  const given = emulation.memory.find(({ index }) => index === argumentIndex(value));
  if (given) return `argument ${given.index + 1}${offsetText(value - given.at)}`;
  if (value === RETURN) return "the caller";
  if (value >= STACK && value < STACK + STACK_SIZE) return "stack";
  const ofThread = threadText(open.image, value);
  if (ofThread !== null) return ofThread;
  if (value >= HEAP && value < THREAD) return "malloc";
  if (value >= GOROUTINE && value < GOROUTINE + GOROUTINE_SIZE) return `goroutine${offsetText(value - GOROUTINE)}`;
  const index = importIndex(address(value));
  return index === null ? null : `import ${open.image.imports[index]?.sourceName ?? "?"}`;
}

/** A number, and what it means. The name of something is enough, but a place in the stack or of malloc needs its address. */
export function addressText(open: OpenImage, emulation: Emulation, value: bigint): string {
  const meaning = meaningOf(open, emulation, value);
  return meaning === null ? hex(value) : meaning === "stack" || meaning === "malloc" ? `${hex(value)} (${meaning})` : meaning;
}

export const offsetText = (offset: bigint) => (offset === 0n ? "" : offset < 0n ? `-${hex(-offset)}` : `+${hex(offset)}`);

/** The instruction where the function is, or the call to the import that stopped it. null: it is not in the image. */
export async function findPlace(open: OpenImage, emulation: Emulation, at: bigint, stack: bigint): Promise<Address | null> {
  const inImage = emulation.toImage(at);
  const isCalled = importIndex(address(at)) !== null || (inImage !== null && (emulation.stop.kind === "import" || "by" in emulation.stop) && emulation.replaced.has(inImage));
  if (!isCalled) return inImage;
  const next = emulation.toImage(await readInteger(emulation.target, address(stack)));
  const start = next === null ? null : open.functions.startOf(address(next - 1n)); // a call can be the last instruction
  const entry = start === null ? null : open.functions.at(start);
  if (entry?.kind !== "code") return next;
  const { code } = open;
  return entry.calls.find(({ from }) => from + BigInt(code.block(code.positionOf(from)!)[0]!.size) === next)?.from ?? next;
}

/** `at`: where it stopped. null: it is not in the image. */
export function stopText(open: OpenImage, emulation: Emulation, at: Address | null): string {
  const { stop } = emulation;
  const text = (value: bigint) => addressText(open, emulation, value);
  const who = "by" in stop && stop.by ? stop.by : "it";
  switch (stop.kind) {
    case "returned": return "it returned";
    case "import": return stop.how === "call" ? `it calls the import ${stop.import.sourceName}` : `it uses the import ${stop.import.sourceName}`;
    case "badAccess": return stop.how === "execute" ? `it jumps to ${text(stop.address)}, which has no code` : `${who} ${stop.how}s ${text(stop.address)}, and it cannot`;
    case "writtenAfter": return `${stop.by} finds that ${afterText(text(stop.address), stop.size)}`;
    case "division": return "it divides by zero, or the result does not fit";
    case "interrupted": return "it was stopped while it ran";
    case "systemCall": return "it makes a system call";
    case "notInstruction": case "notSupported": {
      const position = at === null ? null : open.code.positionOf(at);
      const flow = position === null ? undefined : open.code.block(position)[0]?.flow.kind;
      return flow === undefined || flow === "invalid" ? "there is no instruction here" : flow === "stop" ? "it stops itself" : "the emulator does not know this instruction";
    }
    case "step": case "breakpoint": return "it is paused";
    case "signal": case "exited": case "killed": case "exec": case "entersSystem": case "leavesSystem": case "writes": return stop.kind; // only a process has these
  }
}

/** `at`: the first byte that the function wrote after memory of malloc. */
export const afterText = (at: string, size: bigint) => `it wrote ${at}, after the ${size} bytes that malloc gave`;
