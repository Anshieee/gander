import { describeEmulation, Emulation, parseArgument } from "../../engine/index.ts";
import { Item } from "../output.ts";
import { type RunCommand, USUAL_SECONDS } from "./command.ts";
import { readAll, readSetup } from "./emulationSetup.ts";
import { findFunctionByText } from "./findFunction.ts";

export const emulateCommands: Record<string, RunCommand> = {
  emulate: {
    needs: "emulator",
    summary: "Run one function in an emulator, away from the system: its result and what it changed",
    args: "<function> [argument ...]",
    options: ["set", "returns", "stdin", "seconds"],
    run: async (opened, [name, ...texts], options) => {
      const entry = findFunctionByText(opened, name!);
      if ("problem" in entry) return entry;
      const given = readAll(texts, (text) => parseArgument(text, opened.names));
      if ("problem" in given) return given;
      const setup = await readSetup(opened, options);
      if ("problem" in setup) return setup;
      const emulation = await Emulation.start(opened, entry.address, given, setup);
      if ("problem" in emulation) return { problem: `${name}: ${emulation.problem}` };
      try {
        await emulation.run(options.seconds ?? USUAL_SECONDS);
        const { changes, ...report } = await describeEmulation(opened, entry.address, emulation);
        return { length: 0, report: () => ({ ...report, changes: changes.map(({ what, value }) => new Item({ what, value }, `${what} = ${value}`)) }) };
      } finally {
        emulation.target.close();
      }
    },
  },
};
