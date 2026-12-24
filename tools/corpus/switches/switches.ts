import { join } from "node:path";
import { measureSwitches } from "./measure.ts";

/** Measures the programs that build.sh made. Gives the exit code. */
export async function reportSwitches(folder: string): Promise<number> {
  const total = { programs: 0, real: 0, exact: 0, others: 0 };
  for (const name of [...new Bun.Glob("*.tables").scanSync(folder)].sort()) {
    const program = name.slice(0, -".tables".length);
    const { real, exact, problems, others } = await measureSwitches(join(folder, program));
    for (const problem of problems) console.log(`${program}: ${problem}`);
    total.programs++;
    total.real += real;
    total.exact += exact;
    total.others += others;
  }
  console.log(`${total.programs} programs: ${total.exact} of ${total.real} switches are exact. ${total.others} other tables`);
  return total.exact === total.real ? 0 : 1;
}
