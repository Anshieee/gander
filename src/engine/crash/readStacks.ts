import { CoreDump, readCrashLog, type Stack } from "../../loaders/index.ts";
import { LinkScope } from "../project/linkScope.ts";
import { coreStacks } from "./core/coreStacks.ts";
import { ModuleFiles } from "./core/moduleFiles.ts";

/** More than the part of the header that says what a file is. */
const HEADER_SIZE = 64;

/** false: also when there is no file. */
export async function isCoreDump(path: string): Promise<boolean> {
  return CoreDump.isCore(await Bun.file(path).slice(0, HEADER_SIZE).bytes().catch(() => new Uint8Array()));
}

/** Reads the stacks of a crash log or a core dump. A core dump needs the files of the program and its libraries, which can be in `places`. */
export async function readStacks(logPath: string, program: string, places: readonly string[]): Promise<Stack[] | { problem: string }> {
  if (!(await isCoreDump(logPath))) return readCrashLog(await Bun.file(logPath).text());
  const core = CoreDump.read(Bun.mmap(logPath, { shared: false })); // it can have many gigabytes, and this reads only a few pages
  if ("problem" in core) return core;
  const scope = await LinkScope.open(program, places);
  if ("problem" in scope) return scope;
  const files = new ModuleFiles(async (module) => {
    const link = await scope.findModule(module);
    return link.kind === "found" ? link.path : null;
  });
  await files.load(core.modules);
  return coreStacks(core, files);
}
