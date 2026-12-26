import { expect, test } from "bun:test";
import { join } from "node:path";
import { startEmulator } from "../../emulator/index.ts";
import { openProgram } from "../debugging/testProgram.ts";
import { parseArgument } from "./argument.ts";
import { Emulation } from "./emulation.ts";
import { describeEmulation } from "./report.ts";

// Built from globals.c, without debug information.
const open = await openProgram(join(import.meta.dir, "../../../tests/fixtures/elf/globals"));

const channel = startEmulator();
const isBuilt = !("problem" in channel);
if (isBuilt) channel.close();
const emulatorTest = test.skipIf(!isBuilt);

/** What the function changed. */
async function changes(name: string, ...texts: string[]): Promise<string[]> {
  const start = open.names.find(name)[0]!;
  const given = texts.map((text) => {
    const argument = parseArgument(text, open.names);
    if ("problem" in argument) throw new Error(argument.problem);
    return argument;
  });
  const emulation = await Emulation.start(open, start, given, {});
  if ("problem" in emulation) throw new Error(emulation.problem);
  await emulation.run(20);
  const report = await describeEmulation(open, start, emulation);
  emulation.target.close();
  return report.changes.map(({ what, value }) => `${what} = ${value}`);
}

emulatorTest("a variable is as large as its symbol says, and a text is shown whole", async () => {
  expect(await changes("write_flag")).toEqual(['flag = "01011100010001110000"']);
});

emulatorTest("of a large variable that is not a text, only the part that changed is shown", async () => {
  expect(await changes("write_record")).toEqual(["record+0xe0 = 0x7"]);
});

emulatorTest("a number shows its letters only when it has enough of them, and an address never does", async () => {
  expect(await changes("write_word", "0x6f6c6c6568")).toEqual(['word = 0x6f6c6c6568 "hello"']);
  expect(await changes("write_word", "0x6968")).toEqual(["word = 0x6968"]);
  expect(await changes("write_word", "0x6f6c006568")).toEqual(["word = 0x6f6c006568"]);
  expect(await changes("write_pointer")).toEqual(["pointer = 0x41416320 (record+0x28)"]);
});
