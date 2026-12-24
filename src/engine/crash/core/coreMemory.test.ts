import { expect, test } from "bun:test";
import { join } from "node:path";
import { CoreDump } from "../../../loaders/index.ts";
import { address } from "../../../shared/index.ts";
import { CoreMemory } from "./coreMemory.ts";
import { ModuleFiles } from "./moduleFiles.ts";

test("a dump that the system cut does not have the page where it ends", async () => {
  const bytes = Bun.gunzipSync(await Bun.file(join(import.meta.dir, "../../../../tests/fixtures/core/threads.core.gz")).bytes());
  const read = async (size: number) => {
    const core = CoreDump.read(bytes.subarray(0, size)) as CoreDump;
    const last = address(core.regions.at(-1)!.start); // its bytes are the last ones
    return new CoreMemory(core, () => new ModuleFiles(async () => null)).read(last, 16);
  };
  expect(await read(bytes.length)).toHaveLength(16);
  expect(await read(bytes.length - 100)).toBeNull();
});
