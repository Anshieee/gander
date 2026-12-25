import { expect, test } from "bun:test";
import type { RunCall } from "../run/run.ts";
import { systemCallNumber } from "./systemCalls.ts";
import { inSystem } from "./waits.ts";

const [FUTEX, READ] = [systemCallNumber("futex")!, systemCallNumber("read")!];
const AT = 0x4040c0n;
const INTERRUPTED = -4n;
const WAIT_PRIVATE = 128n;

const eight = (value: bigint) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt.asUintN(64, value), true);
  return bytes;
};
const callOf = (where: string, path = "/lib/libc.so.6"): RunCall => ({ at: null, module: { path, buildId: null, offset: null }, where });

/** A thread in `call`, with a mutex at `AT` that thread 13 has. `asks`: the registers do not come with the number of the call. */
function stopped({ call = FUTEX, rax = INTERRUPTED, command = WAIT_PRIVATE, value = 2, owner = 13, code = "0f05", asks = false, calls = [callOf("libc.so.6"), callOf("pthread_mutex_lock")] } = {}) {
  const registers = new Map([["rax", eight(rax)], ["rdi", eight(AT)], ["rsi", eight(command)], ["rdx", eight(2n)], ["rip", eight(0x1002n)], ["orig_rax", asks ? new Uint8Array() : eight(BigInt(call))]]);
  const memory = new Map([[0x1000n, Uint8Array.fromHex(code)], [AT, eight(BigInt(value)).slice(0, 4)], [AT + 8n, eight(BigInt(owner)).slice(0, 4)]]);
  const process = {
    registers: async () => registers, threads: async () => [{ id: "p1.a", name: "" }, { id: "p1.d", name: "" }],
    target: { read: async (at: bigint) => memory.get(at) ?? null, register: async () => eight(BigInt(call)) },
  };
  return inSystem(process as never, { textOf: (at: bigint) => `0x${at.toString(16)}` } as never, calls);
}

test("a thread that waits for a mutex says which one, and who has it", async () => {
  const waits = { waitsFor: "0x4040c0, which thread 13 has" };
  expect(await stopped()).toEqual(waits);
  expect(await stopped({ asks: true })).toEqual(waits); // QEMU
  expect(await stopped({ rax: BigInt(FUTEX) })).toEqual(waits); // a thread that nothing interrupted
  expect(await stopped({ rax: -512n })).toEqual(waits); // Linux
});

test("without a mutex of glibc, or without a thread that has it, only the address is sure", async () => {
  const address = { waitsFor: "0x4040c0" };
  expect(await stopped({ owner: 0 })).toEqual(address);
  expect(await stopped({ owner: 99 })).toEqual(address);
  expect(await stopped({ calls: [callOf("libc.so.6"), callOf("pthread_cond_wait")] })).toEqual(address);
  expect(await stopped({ calls: [callOf("pthread_mutex_lock", "/lib/ld-musl-x86_64.so.1")] })).toEqual(address);
});

test("other calls have their name, and code that runs has nothing", async () => {
  expect(await stopped({ call: READ })).toEqual({ call: "read" });
  expect(await stopped({ value: 0 })).toEqual({ call: "futex" }); // it goes on now
  expect(await stopped({ command: 129n })).toEqual({ call: "futex" }); // it wakes others
  expect(await stopped({ rax: 0n })).toBeNull(); // the call ended
  expect(await stopped({ code: "4889" })).toBeNull();
});
