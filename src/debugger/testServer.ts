import { join } from "node:path";

const FIXTURES = join(import.meta.dir, "../../tests/fixtures/debugger");
export const PROGRAM = join(FIXTURES, "program");
/** It frees the same memory twice. */
export const CRASH = join(FIXTURES, "crash");

/** Such as `ssh linux`, to record the sessions again. */
const machine = process.env.GANDER_RECORD;
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** The command that debugs the program: what gdbserver answered once, or a real one that is recorded. `log`: the file for what it is asked. */
export function serverCommand(session: string, log: string, remote = `env -i gdbserver - ./program ${session.startsWith("start") ? "" : session[0]}`): string {
  const recording = join(FIXTURES, `${session}.json`);
  const run = (script: string, ...more: string[]) => ["bun", join(FIXTURES, script), recording, log, ...more].map(quote).join(" ");
  return machine === undefined ? run("replay.ts") : run("record.ts", `${machine} ${quote(remote)}`);
}
