import { type Connected, connectToServer, type QemuProgram, startQemu, Target } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { entryOf } from "./auxv.ts";
import { NORMAL_SIGNALS } from "./signals.ts";

/** Enough for the headers of the file and its build ID. */
const START_SIZE = 0x400;

/** `moved`: how far the process has the file from its own addresses. `ready`: its first instruction. */
interface StartedTarget { target: Target; connected: Connected; wasRunning: boolean; moved: bigint; ready: Address }

/** Connects to a process, and checks that it is of the open file. `server`: `host:port`, a command that talks with gdbserver, or what QEMU has to run. */
export async function startTarget(image: OpenImage["image"], memory: OpenImage["memory"], server: string | QemuProgram, say: (text: string) => void): Promise<StartedTarget | { problem: string }> {
  const { entry, mappings } = image;
  if (entry === null) return { problem: "only a program can run, and this file has no entry point" };
  const connected = await (typeof server === "string" ? connectToServer(server) : startQemu(server, say));
  if ("problem" in connected) return connected;
  const { channel, output } = connected;
  let target: Target;
  try {
    target = await Target.connect(channel);
  } catch {
    channel.close();
    return { problem: `there is no debugger there${output.text === "" ? "" : `: ${output.text.trim()}`}` };
  }
  const moved = entryOf(await target.about("auxv")) - entry;
  const [first] = mappings;
  const start = memory.read(first!.address, START_SIZE);
  const inProcess = await target.read(address(first!.address + moved), start.length);
  const wasRunning = await target.wasRunning();
  if (!inProcess || !Buffer.from(start).equals(inProcess)) {
    if (wasRunning) await target.detach();
    else target.kill();
    channel.close();
    return { problem: "the process is of another file" };
  }
  await target.ignoreSignals(NORMAL_SIGNALS);
  return { target, connected, wasRunning, moved, ready: address(entry + moved) };
}
