/** Runs the cases in the emulator, as `run.c` does on a real processor. */
import { Target } from "../../src/debugger/index.ts";
import { startEmulator } from "../../src/emulator/index.ts";
import { address } from "../../src/shared/index.ts";
import { type Case, CODE, CODE_SIZE, DATA, DATA_SIZE, FLAGS, hash, makeData, REGISTERS, VECTORS } from "./cases.ts";

const vectorName = (i: number) => (i < VECTORS / 2 ? `xmm${i}` : `ymm${i - VECTORS / 2}h`);

/** For each case, a hash of the result, or why it stopped. */
export async function emulate(cases: readonly Case[]): Promise<string[]> {
  const channel = startEmulator();
  if ("problem" in channel) throw new Error(channel.problem);
  const target = await Target.connect(channel);
  const data = makeData();
  await target.emulator.map(DATA, BigInt(DATA_SIZE), { read: true, write: true, execute: false });
  await target.write(DATA, data);
  await target.emulator.map(CODE, BigInt(cases.length * CODE_SIZE), { read: true, write: false, execute: true });
  const placeOf = (i: number) => address(CODE + BigInt(i * CODE_SIZE));
  // An instruction that does not exist goes after each one, because the emulator translates all until the next jump.
  for (const [i, { code }] of cases.entries()) await target.write(placeOf(i), Buffer.concat([code, Uint8Array.of(0x0f, 0x0b)]));
  const results: string[] = [];
  for (const [i, { code, registers, flags, vectors }] of cases.entries()) {
    const values: [string, Uint8Array][] = [
      ...REGISTERS.map((name, k): [string, Uint8Array] => [name, bytesOf(registers[k]!)]),
      ["eflags", bytesOf(flags).subarray(0, 4)], ["rip", bytesOf(placeOf(i))],
      ...Array.from({ length: VECTORS }, (_, k): [string, Uint8Array] => [vectorName(k), vectors.subarray(16 * k, 16 * k + 16)]),
    ];
    await Promise.all(values.map(([name, value]) => target.setRegister(name, value)));
    const end = address(placeOf(i) + BigInt(code.length));
    await target.setBreakpoint(end, true);
    const { reason } = await target.run();
    await target.setBreakpoint(end, false);
    const after = await target.registers();
    const memory = (await target.read(DATA, DATA_SIZE))!;
    results.push(reason.kind !== "breakpoint" ? reason.kind : hash(
      ...REGISTERS.map((name) => after.get(name)!), bytesOf(BigInt(Buffer.from(after.get("eflags")!).readUInt32LE()) & FLAGS),
      ...Array.from({ length: VECTORS }, (_, k) => after.get(vectorName(k))!), memory,
    ));
    if (!Buffer.from(memory).equals(data)) await target.write(DATA, data);
  }
  target.close();
  return results;
}

function bytesOf(value: bigint): Uint8Array {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(value);
  return bytes;
}
