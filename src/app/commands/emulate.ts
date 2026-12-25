import { type Argument, describeEmulation, Emulation, parseArgument, parseSetting, replacedFunctions, type Setting } from "../../engine/index.ts";
import { Item } from "../output.ts";
import type { RunCommand } from "./command.ts";
import { findFunctionByText } from "./findFunction.ts";

export const emulateCommands: Record<string, RunCommand> = {
  emulate: {
    needs: "emulator",
    summary: "Run one function in an emulator, away from the system: its result and what it changed",
    args: "<function> [argument ...]",
    options: ["set", "returns", "seconds"],
    run: async (opened, [name, ...texts], { seconds, results: resultTexts, settings: settingTexts }) => {
      const entry = findFunctionByText(opened, name!);
      if ("problem" in entry) return entry;
      const given: Argument[] = [];
      for (const text of texts) {
        const argument = parseArgument(text, opened.names);
        if ("problem" in argument) return argument;
        given.push(argument);
      }
      const imports = [...opened.image.imports, ...replacedFunctions(opened, entry.address).values()];
      const results = new Map<string, bigint>();
      for (const text of resultTexts) {
        const [, importName, value] = /^([^=]+)=(-?\d+|0x[0-9a-f]+)$/i.exec(text) ?? [];
        if (importName === undefined) return { problem: `${text} is not a result. It can be getpid=5` };
        const [imported, ...others] = imports.filter((entry) => entry.name === importName || entry.sourceName === importName);
        if (others.length > 0) return { problem: `${importName} can be ${[imported!, ...others].map(({ name }) => name).join(", ")}` };
        if (!imported) return { problem: `there is no import ${importName}` };
        if (imported.kind === "data") return { problem: `${importName} is data and not a function, so it gives nothing back` };
        results.set(imported.name, BigInt(value!));
      }
      const settings: Setting[] = [];
      for (const text of settingTexts) {
        const setting = parseSetting(opened, text);
        if ("problem" in setting) return setting;
        settings.push(setting);
      }
      const emulation = await Emulation.start(opened, entry.address, given, { results, settings });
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
