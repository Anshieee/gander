import type { Operand, Register } from "../../decoder/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import { readFunction } from "../listing/instructions.ts";
import { pointsTo } from "../inference/called.ts";
import { followValues } from "../inference/followValues.ts";
import { hasTooMuchCode } from "../inference/tooMuchCode.ts";
import { nameOfRegister } from "../inference/variables.ts";
import type { CodeFunction } from "../discovery/function.ts";
import type { OpenImage } from "../openImage.ts";
import type { CallState } from "../run/placeValue.ts";
import { DWARF } from "../run/registers.ts";
import type { RunView } from "../run/run.ts";
import type { DebugSession } from "./debugSession.ts";

type Stopped = Pick<DebugSession, "path" | "shared">;

const CHECK = "__stack_chk_fail";
const POINTER = 8;
const PAGE = 4096n;
/** Where the thread has the number of all the canaries. */
const CANARY = /fs:\[0x28\]$/;
const FRAME = new Set(["rsp", "rbp"]);
/** How many instructions can be between the two that read the canaries. */
const MAX_CHECK = 3;

/** The instruction where the process crashed adds an index to the address of a global variable, and the index is too large. */
export async function globalNote(open: OpenImage, run: Stopped, { at }: RunView): Promise<string[]> {
  const entry = at?.path === run.path ? codeAt(open, at.address) : null;
  if (!entry || hasTooMuchCode(entry)) return [];
  const step = followValues(open, entry).steps.get(at!.address);
  const access = step?.instruction.access;
  const places = access ? pointsTo(open, { base: step!.base, index: step!.index, operand: access }) : null;
  if (!access || places?.step == null || places.starts.size !== 1) return [];
  const stop = await run.shared.stop(run.path);
  const place = stop && placeOf(stop.calls[0], access);
  if (place == null) return [];
  const now = place - stop!.distance;
  const start = address(BigInt.asUintN(64, places.origin));
  const variable = open.variables.at(start) ?? open.names.sizedAt(start);
  const verb = step!.instruction.writesMemory ? "writes" : "reads";
  if (!variable?.size) return [`it ${verb} at ${hex(start)} plus an index, and got ${distanceText(now - start)}`];
  const end = address(variable.address + BigInt(variable.size));
  if (now >= variable.address && now + BigInt(access.width) <= end) return []; // the memory is there, and it cannot be used so
  const name = open.names.at(variable.address) ?? hex(variable.address);
  const text = `it ${verb} at ${name} plus an index, and got ${now < variable.address ? distanceText(now - variable.address) : `${hex(now - end)} bytes after its end, ${hex(end)}`}`;
  // It wrote one element after the other when it crashed at the start of a page. With one jump there, nothing wrote at the end.
  return [verb === "writes" && now >= end && place % PAGE < places.step ? `${text}. --at write:${hex(end)}:1 stops when something writes there` : text];
}

const distanceText = (distance: bigint) => `${hex(distance < 0n ? -distance : distance)} bytes ${distance < 0n ? "before" : "after"} it`;

/** A function found that something wrote over its canary, the number between its variables and its return address. */
export async function canaryNote(open: OpenImage, run: Stopped, { calls }: RunView): Promise<string[]> {
  for (const [i, { at }] of calls.entries()) {
    const entry = at?.path === run.path ? codeAt(open, at.address) : null;
    const to = entry?.calls.find(({ from }) => from === at!.address)?.to;
    if (!to || (to.kind === "import" ? to.import.sourceName : to.kind === "function" ? open.names.ofFunction(to.address) : null) !== CHECK) continue;
    const access = canaryOf(open, entry!);
    const place = access && placeOf((await run.shared.stop(run.path))?.calls[i], access);
    if (place == null) return [];
    const where = hex(address(place));
    return [`something wrote past a variable in the stack of ${open.names.ofFunction(entry!.address)}, over its canary at ${where}. The last stop of --at write:${where}:${POINTER} --stops 1000 before the crash shows what did it`];
  }
  return [];
}

/** Where a function has its canary, from the code that compares it with the one of the thread. With a check there, `rsp` is the same as in the call after it. */
export function canaryOf({ code }: OpenImage, entry: CodeFunction): Operand | null {
  const lines = [...readFunction(code, entry)].flatMap((piece) => (piece.kind === "instruction" ? [piece.instruction] : []));
  for (const [i, { offset, writes }] of lines.entries()) {
    const { mnemonic, operands } = code.text(offset);
    if (!CANARY.test(operands)) continue;
    // GCC: `mov rax, [rsp + 8]`, `sub rax, fs:[0x28]`. Clang: `mov rax, fs:[0x28]`, `cmp rax, [rsp + 8]`.
    const isFirst = mnemonic === "mov";
    const near = isFirst ? lines.slice(i + 1, i + 1 + MAX_CHECK) : lines.slice(Math.max(0, i - MAX_CHECK), i).reverse();
    const found = near.find(({ access, writes: other }) => access?.width === POINTER && (isFirst || writes === 0 || other === writes));
    if (!found || found.writesMemory) continue; // the start of the function, which stores it
    const { base, index } = found.access!;
    if (index === null && base !== null && FRAME.has(nameOfRegister(base))) return found.access;
  }
  return null;
}

function codeAt({ functions }: OpenImage, at: Address): CodeFunction | null {
  const start = functions.startOf(at);
  const found = start === null ? null : functions.at(start);
  return found?.kind === "code" ? found : null;
}

/** Where the process has an operand. null: a register is not known. */
function placeOf(call: CallState | undefined, { base, index, scale, displacement }: Operand): bigint | null {
  const valueOf = (register: Register | null) => (register === null ? 0n : call?.registers[DWARF.indexOf(nameOfRegister(register))] ?? null);
  const [from, times] = [valueOf(base), valueOf(index)];
  return from === null || times === null ? null : BigInt.asUintN(64, from + times * BigInt(scale) + displacement);
}
