import { type Argument, describeEmulation, Emulation, parseArgument, parseResult, parseSetting, type Setting } from "../../engine/index.ts";
import { Item } from "../output.ts";
import type { RunCommand } from "./command.ts";
import { findFunctionByText } from "./findFunction.ts";

export const emulateCommands: Record<string, RunCommand> = {
  emulate: {
    needs: "emulator",
    summary: "Run one function in an emulator, away from the system: its result and what it changed",
    args: "<function> [argument ...]",
    options: ["set", "returns", "stdin", "seconds"],
    run: async (opened, [name, ...texts], { seconds, input: inputPath, results: resultTexts, settings: settingTexts }) => {
      const entry = findFunctionByText(opened, name!);
      if ("problem" in entry) return entry;
      const given: Argument[] = [];
      for (const text of texts) {
        const argument = parseArgument(text, opened.names);
        if ("problem" in argument) return argument;
        given.push(argument);
      }
      const results = new Map<string, bigint>();
      for (const text of resultTexts) {
        const result = parseResult(opened, text);
        if ("problem" in result) return result;
        results.set(result.name, result.value);
      }
      const settings: Setting[] = [];
      for (const text of settingTexts) {
        const setting = parseSetting(opened, text);
        if ("problem" in setting) return setting;
        settings.push(setting);
      }
      const input = inputPath === null ? null : await Bun.file(inputPath).bytes();
      const emulation = await Emulation.start(opened, entry.address, given, { results, settings, input });
      if ("problem" in emulation) return { problem: `${name}: ${emulation.problem}` };
      try {
        await emulation.run(seconds);
        const { changes, ...report } = await describeEmulation(opened, entry.address, emulation);
        return { length: 0, report: () => ({ ...report, changes: changes.map(({ what, value }) => new Item({ what, value }, `${what} = ${value}`)) }) };
      } finally {
        emulation.target.close();
      }
    },
  },
};
