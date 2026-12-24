import { type Address, address, hex } from "../../shared/index.ts";
import { shapeOfTyped } from "../inference/typed.ts";
import { describeAddress, decodeText, referenceText } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import { shapeOf } from "../values/shape.ts";
import { numberText } from "../values/simpleValue.ts";
import type { Emulation, EmulationStop } from "./emulation.ts";
import { integerOf, readInteger } from "./integers.ts";
import { HEAP, importIndex, RETURN, STACK, STACK_SIZE, THREAD } from "./layout.ts";

/** Something that the function did. */
export interface Effect { what: string; value: string }

const MAX_BYTES = 32;

/** What an emulated function did until now: why it stopped, its result and the memory that it changed. */
export async function describeEmulation(open: OpenImage, start: Address, emulation: Emulation): Promise<Effect[]> {
  const registers = await emulation.target.registers();
  const { returns, parameters } = open.signatures.at(start)?.function ?? {};
  const text = (value: bigint) => addressText(open, emulation, value);
  const integer = (name: string) => integerOf(registers.get(name)!);
  const effects: Effect[] = [{ what: "stopped", value: stopText(emulation.stop, text) }];
  if (emulation.stop.kind !== "returned") {
    // A call to an import is already at the address of the import, and the place of the call is on the stack.
    const isInImport = importIndex(address(integer("rip"))) !== null;
    effects.push(isInImport ? { what: "returns to", value: text(await readInteger(emulation.target, address(integer("rsp")))) } : { what: "at", value: text(integer("rip")) });
  } else if (returns !== null) {
    const shape = returns === undefined ? undefined : shapeOfTyped({ types: open.signatures.at(start)!.types, id: returns });
    const isNumber = shape?.kind === "number" && Number(shape.size) <= 8;
    const register = isNumber && shape.format === "float" ? "xmm0" : "rax";
    const bytes = Uint8Array.from(registers.get(register)!.subarray(0, isNumber ? Number(shape.size) : 8));
    effects.push({ what: "result", value: isNumber ? numberText(shape, { bits: null }, bytes) : text(integer("rax")) });
  }
  effects.push({ what: "instructions", value: String(emulation.steps) });
  for (const { index, at, bytes } of emulation.memory) {
    const now = (await emulation.target.read(at, bytes.length))!;
    if (!Buffer.from(now).equals(bytes)) effects.push({ what: parameters?.[index]?.name ?? `argument ${index + 1}`, value: bytesText(now) });
  }
  return [...effects, ...(await findChanges(open, emulation))];
}

/** The variables of the image that have another value than when it was loaded. */
async function findChanges(open: OpenImage, emulation: Emulation): Promise<Effect[]> {
  const changes: Effect[] = [];
  for (const { address: first, bytes: before } of emulation.writable) {
    const now = (await emulation.target.read(emulation.toProgram(first), before.length))!;
    for (let i = 0; i < now.length;) {
      if (now[i] === before[i]) {
        i++;
        continue;
      }
      const at = address(first + BigInt(i));
      const variable = open.variables.at(at);
      const start = variable ? Math.max(0, Number(variable.address - first)) : i - (i % 8);
      const end = variable ? start + variable.size : start + 8;
      const bytes = now.slice(start, end);
      const shape = variable && shapeOf(open.debug.types, variable.type);
      const name = variable?.name ?? referenceText(describeAddress(open, address(first + BigInt(start))));
      const value = shape?.kind === "number" ? numberText(shape, { bits: null }, bytes) : bytes.length === 8 ? addressText(open, emulation, integerOf(bytes)) : bytesText(bytes);
      changes.push({ what: name, value });
      i = end;
    }
  }
  return changes;
}

/** What a number means when it is an address: `main+0x12`, `argument 1+0x4` or `stack+0x20`. */
function addressText(open: OpenImage, emulation: Emulation, value: bigint): string {
  const inImage = emulation.toImage(value);
  if (inImage !== null) {
    const start = open.functions.startOf(inImage);
    if (start === null) return referenceText(describeAddress(open, inImage));
    return `${open.names.ofFunction(start)}${offsetText(inImage - start)}`;
  }
  const given = emulation.memory.find(({ at, bytes }) => value >= at && value <= at + BigInt(bytes.length));
  if (given) return `argument ${given.index + 1}${offsetText(value - given.at)}`;
  if (value >= STACK && value < STACK + STACK_SIZE) return `${hex(value)} (stack)`;
  if (value === RETURN) return "the caller";
  if (value >= HEAP && value < THREAD) return `${hex(value)} (malloc)`;
  return hex(value);
}

const offsetText = (offset: bigint) => (offset === 0n ? "" : `+${hex(offset)}`);

/** Text when it is text, and the first bytes when it is not. */
function bytesText(bytes: Uint8Array): string {
  const end = bytes.findLastIndex((byte) => byte !== 0) + 1;
  const text = end > 0 ? decodeText(bytes.subarray(0, end)) : null;
  return text === null ? `${bytes.subarray(0, MAX_BYTES).toHex()}${bytes.length > MAX_BYTES ? "..." : ""}` : JSON.stringify(text);
}

function stopText(stop: EmulationStop, text: (value: bigint) => string): string {
  const who = "by" in stop && stop.by ? stop.by : "it";
  switch (stop.kind) {
    case "returned": return "it returned";
    case "import": return stop.how === "call" ? `it calls the import ${stop.import.name}` : `it uses the import ${stop.import.name}`;
    case "badAccess": return stop.how === "execute" ? `it jumps to ${text(stop.address)}, which has no code` : `${who} ${stop.how}s ${text(stop.address)}, and it cannot`;
    case "division": return "it divides by zero, or the result does not fit";
    case "interrupted": return "it ran for too long";
    case "systemCall": return "it makes a system call";
    case "notInstruction": return "there is no instruction here";
    case "notSupported": return "the emulator does not know this instruction";
    case "step": case "breakpoint": return "it is paused";
    case "signal": return `signal ${stop.signal}`;
  }
}
