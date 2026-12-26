import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { integerBytes } from "../run/integers.ts";
import { stopText } from "./describe.ts";
import type { Emulation } from "./emulation.ts";

/** One that could not finish, such as one that needs another library. The program is as if it never ran. */
export interface FailedConstructor { at: Address; why: string }

/** How long all of them can take. */
const SECONDS = 5;
/** They get the arguments and the environment of the program, and here there are none. */
const ARGUMENTS = ["rdi", "rsi", "rdx"];

/** Runs what the system would run before `start`, because the functions of the program can need the variables that it fills. */
export async function runConstructors(open: OpenImage, emulation: Emulation, start: Address): Promise<FailedConstructor[]> {
  const { constructors, entry } = open.image;
  if (start === entry || constructors.includes(start)) return [];
  const failed: FailedConstructor[] = [];
  const end = performance.now() + SECONDS * 1000;
  for (const at of constructors) {
    const { steps } = emulation;
    await emulation.prepare(at, new Map(ARGUMENTS.map((name) => [name, integerBytes(0n)])));
    await emulation.run(Math.max(0, end - performance.now()) / 1000);
    emulation.isInterrupted = false;
    if (emulation.stop.kind === "returned") continue;
    failed.push({ at, why: await stopText(open, emulation, null) });
    await emulation.goBackTo(steps);
  }
  return failed;
}
