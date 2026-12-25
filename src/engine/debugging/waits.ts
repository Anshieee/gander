import { basename } from "node:path";
import { numberOf } from "../../debugger/index.ts";
import { address } from "../../shared/index.ts";
import { integerOf } from "../run/integers.ts";
import { registerValue } from "../run/liveValues.ts";
import type { ProcessPlaces } from "../run/processPlaces.ts";
import type { RunCall } from "../run/run.ts";
import type { Process } from "./process.ts";
import { systemCallName, systemCallNumber } from "./systemCalls.ts";

const SYSCALL = "0f05";
/** What Linux and QEMU give back when something stops the program in the middle of a call: EINTR, and those that start the call again. */
const INTERRUPTED = new Set([-4n, -512n, -513n, -514n, -516n]);
/** The part of the second argument of `futex` that says what to do. */
const FUTEX_COMMAND = 0x7fn;
/** FUTEX_WAIT and FUTEX_WAIT_BITSET. */
const WAITS = new Set([0n, 9n]);
/** The owner of a mutex of glibc is 8 bytes after the number that `futex` waits for. The other libcs have something else there. */
const OWNER = 8n;
const GLIBC = new Set(["libc.so.6", "libpthread.so.0"]);
/** `pthread_mutex_lock` can have a function of its own that waits. */
const LOCK_CALLS = 3;

/** What the active thread does in the system. `waitsFor`: such as `0x404100, which thread 10 has`. `call`: such as `read`. null: it runs its own code. */
export type InSystem = { waitsFor: string } | { call: string } | null;

/** `calls`: those of the active thread. */
export async function inSystem(process: Process, places: ProcessPlaces, calls: readonly RunCall[]): Promise<InSystem> {
  const { target } = process;
  const registers = await process.registers();
  const value = (name: string) => registerValue(registers, name);
  const sent = registers.get("orig_rax");
  const asked = sent?.length === 8 ? sent : await target.register("orig_rax");
  if (asked === null) return null;
  const [number, result] = [integerOf(asked), BigInt.asIntN(64, value("rax"))];
  if (result !== number && !INTERRUPTED.has(result)) return null;
  if ((await target.read(address(value("rip") - 2n), 2))?.toHex() !== SYSCALL) return null;
  const call = { call: systemCallName(Number(number)) };
  if (Number(number) !== systemCallNumber("futex") || !WAITS.has(value("rsi") & FUTEX_COMMAND)) return call;

  const at = value("rdi");
  const numberAt = async (at: bigint) => {
    const bytes = await target.read(address(at), 4);
    return bytes && new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  };
  if ((await numberAt(at)) !== Number(BigInt.asUintN(32, value("rdx")))) return call; // it is about to go on
  const isMutex = calls.slice(0, LOCK_CALLS).some(({ module, where }) => module && GLIBC.has(basename(module.path)) && /^_*pthread_mutex_lock(?:\+|$)/.test(where));
  const owner = isMutex ? await numberAt(at + OWNER) : null;
  const isThread = owner !== null && (await process.threads()).some(({ id }) => numberOf(id) === owner);
  return { waitsFor: `${places.textOf(at)}${isThread ? `, which thread ${owner} has` : ""}` };
}
