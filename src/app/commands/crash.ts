import { createListing, findCrash, type OpenImage, placeText } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import type { CodeCommand } from "./command.ts";
import { describeLine } from "./describeLine.ts";
import { instructionText } from "./function.ts";

export const crashCommands: Record<string, CodeCommand> = {
  crash: {
    needs: "code",
    summary: "The code of each call in a crash log of ASan, Valgrind, gdb, systemd, glibc or the kernel of Linux",
    args: "<log>",
    run: async (opened, [logPath], _author, path) => {
      if (logPath === undefined) return { problem: "say which file has the log" };
      const stacks = findCrash(opened, path, await Bun.file(logPath).text());
      if ("problem" in stacks) return stacks;
      return stacks.flatMap(({ title, frames }, i) => frames.map(({ index, at, name, module, source }, j) => {
        const line = at === null ? null : opened.debug.lines.at(at);
        return {
          stack: i + 1, frame: index, at: at && hex(at),
          function: at === null ? name : functionAt(opened, at),
          code: at === null ? null : codeAt(opened, at),
          source: describeLine(line ?? source), module,
          title: j === 0 ? title : null,
        };
      }));
    },
  },
};

function functionAt({ functions, names }: OpenImage, at: Address): string {
  const start = functions.startOf(at)!;
  return placeText({ where: names.ofFunction(start), offset: Number(at - start) });
}

function codeAt(opened: OpenImage, at: Address): string {
  const { functions } = opened;
  return instructionText(createListing(opened, functions.at(functions.startOf(at)!)!).findLast(({ address }) => address <= at)!);
}
