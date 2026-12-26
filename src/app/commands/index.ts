import { changesCommands } from "./changes.ts";
import { codeCommands } from "./code.ts";
import type { Command } from "./command.ts";
import { correctionCommands } from "./corrections.ts";
import { crashCommands } from "./crash.ts";
import { dataCommands } from "./data.ts";
import { declareCommands } from "./declare.ts";
import { editCommands } from "./edits.ts";
import { emulateCommands } from "./emulate.ts";
import { fuzzCommands } from "./fuzz.ts";
import { heapCommands } from "./heap.ts";
import { imageCommands } from "./image.ts";
import { linkCommands } from "./links.ts";
import { markCommands } from "./marks.ts";
import { offsetCommands } from "./offsets.ts";
import { ranCommands } from "./ran.ts";
import { relocationCommands } from "./relocations.ts";
import { routeCommands } from "./routes.ts";
import { runCommands } from "./run.ts";
import { typeCommands } from "./types.ts";

/** The commands, in the order of the help. */
export const GROUPS: Record<string, Record<string, Command>> = {
  "Code and data": { ...codeCommands, ...dataCommands, ...offsetCommands, ...routeCommands, ...crashCommands, ...heapCommands, ...changesCommands },
  "Types and variables": typeCommands,
  "Run it": { ...runCommands, ...ranCommands, ...emulateCommands, ...fuzzCommands },
  "Write down what you find": { ...editCommands, ...markCommands, ...declareCommands, ...correctionCommands },
  "The file and its libraries": { ...imageCommands, ...relocationCommands, ...linkCommands },
};

export const COMMANDS: Record<string, Command> = Object.assign({}, ...Object.values(GROUPS));
