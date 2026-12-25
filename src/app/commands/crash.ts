import { codePlaceText, createListing, findCrash, findRow, type OpenImage, readStacks } from "../../engine/index.ts";
import { type Address, hex } from "../../shared/index.ts";
import { instructionText } from "./codeLine.ts";
import type { CodeCommand } from "./command.ts";
import { describeLine } from "./describeLine.ts";

export const crashCommands: Record<string, CodeCommand> = {
  crash: {
    needs: "code",
    summary: "The code of each call in a crash log of ASan, Valgrind, gdb, systemd, glibc or the kernel of Linux, or in a core dump of Linux",
    args: "<log or core>",
    options: ["libraries"],
    run: async (opened, [logPath], _author, { path, libraries }) => {
      const read = await readStacks(logPath!, path, libraries);
      if ("problem" in read) return read;
      const stacks = findCrash(opened, path, read);
      if ("problem" in stacks) return stacks;
      return stacks.flatMap(({ title, frames }, i) => frames.map(({ index, at, name, module, source }, j) => {
        const line = at === null ? null : opened.debug.lines.at(at);
        return {
          stack: i + 1, frame: index, address: at && hex(at),
          where: at === null ? name : codePlaceText(opened, at),
          code: at === null ? null : codeAt(opened, at),
          source: describeLine(line ?? source), module: module && module.path,
          title: j === 0 ? title : null,
        };
      }));
    },
  },
};

function codeAt(opened: OpenImage, at: Address): string {
  const found = opened.functions.at(opened.functions.startOf(at)!)!;
  const rows = createListing(opened, found);
  return instructionText(rows[findRow(rows, found.kind === "code" ? found.parts : [], at)]!, opened);
}
