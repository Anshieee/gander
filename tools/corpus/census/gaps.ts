import { join } from "node:path";
import { fetchMissing } from "../fetch.ts";
import { pathOf, readEntries } from "../manifest.ts";
import { findDwarfFeatures } from "./dwarfFeatures.ts";
import { findElfFeatures } from "./elfFeatures.ts";
import type { Constants } from "./readConstants.ts";

const LLVM = process.env.LLVM_BIN ?? "/opt/homebrew/opt/llvm/bin";
const AT_ONCE = 8;

/** Why a constant does not need a file. The pattern matches the whole name. */
interface Explanation { pattern: string; reason: string }

/** Prints the constants of ELF and DWARF that no file has. Gives 1 when one of them has no explanation. */
export async function reportGaps(): Promise<number> {
  const { elf, dwarf }: { elf: Constants; dwarf: string[] } = await Bun.file(join(import.meta.dir, "constants.json")).json();
  const explanations: Explanation[] = await Bun.file(join(import.meta.dir, "explanations.json")).json();
  const names = new Set(dwarf);
  const entries = await readEntries();
  const problems = await fetchMissing(entries);
  const seen = new Set<string>();
  const left = entries.filter((entry) => !problems.has(entry)).map(pathOf);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let path = left.pop(); path; path = left.pop()) {
      const features = findElfFeatures(await Bun.file(path).bytes(), elf);
      if (!features) continue;
      for (const feature of [...features, ...await findDwarfFeatures(path, names, LLVM)]) seen.add(feature.replace(" kept by the linker", ""));
    }
  }));

  const missing = [...Object.values(elf).flatMap((family) => Object.values(family)), ...dwarf].filter((name) => !seen.has(name));
  const explained = Map.groupBy(missing, (name) => explanations.find(({ pattern }) => new RegExp(`^(?:${pattern})$`).test(name))?.reason);
  for (const [reason, names] of explained) console.log(`${reason ?? "WITHOUT AN EXPLANATION"}\n  ${names.join(" ")}\n`);
  const open = explained.get(undefined)?.length ?? 0;
  console.log(`${seen.size} features in ${entries.length - problems.size} files. ${missing.length} constants have no file, and ${open} of them have no explanation`);
  return open > 0 ? 1 : 0;
}
