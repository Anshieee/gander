import { expect, test } from "bun:test";
import { join } from "node:path";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readCrashLog, readDebugInfo } from "../../loaders/index.ts";
import { analyzeImage } from "../openImage.ts";
import { findCrash } from "./findCrash.ts";

const LOGS = join(import.meta.dir, "../../../tests/fixtures/logs");

// crash-mod.ko was built from crash-mod.c in Debian 7, and its log is of the same computer.
test("each call of a kernel log is an instruction of the module", async () => {
  const loaded = loadImage(await Bun.file(join(LOGS, "crash-mod.ko")).bytes());
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  const { image, bytes } = loaded;
  const open = analyzeImage(await openDecoder(), image, await readDebugInfo(image, bytes), bytes);
  const stacks = readCrashLog(await Bun.file(join(LOGS, "kernel-null.debian-wheezy.txt")).text());
  // The kernel writes the name of the module as crash_mod.
  const found = findCrash(open, "/some/where/crash-mod.ko", stacks);
  if ("problem" in found) throw new Error(found.problem);
  const places = found[0]!.frames.map(({ at, name }) => at === null ? name : `${open.names.at(open.functions.startOf(at)!)}:${open.debug.lines.at(at)?.line}`);
  // This kernel wrote divide+0xf, which is after the end of `divide`: it is the start of `put`.
  expect(places).toEqual(["put:11", "choose:19", "start:27", "do_one_initcall", "sys_init_module", "system_call_fastpath"]);
});
