import { openFile } from "../../src/engine/storage/openFile.ts";
import { userFolders } from "../../src/engine/index.ts";
import { loadImage } from "../../src/loaders/index.ts";
import type { Address } from "../../src/shared/index.ts";

/**
 * Compares the names that gander gives with the symbols: `bun tools/known-libraries/check.ts stripped:with-symbols ...`. The second one can be a file
 * with only debug information. `SHOWN=50` shows more of the wrong ones.
 */

/** What the compiler adds to a name is not part of it. */
const clean = (name: string) => name.replace(/\.llvm\.\d+/, "").replace(/\.(constprop|part|isra|cold|lto_priv|llvm).*|(::|17)h[0-9a-f]{16}E?$|\.\d+$/, "");
const SHOWN = Number(process.env.SHOWN ?? 10);

for (const pair of process.argv.slice(2)) {
  const [stripped, full] = pair.split(":");
  const loaded = loadImage(await Bun.file(full!).bytes());
  if (loaded.kind !== "loaded") throw new Error(`${full}: ${loaded.reason}`);
  const names = new Map<Address, Set<string>>();
  const code = new Set<Address>();
  for (const { address, name, sourceName, kind } of loaded.image.symbols) {
    names.set(address, (names.get(address) ?? new Set()).add(clean(name)).add(clean(sourceName)));
    if (kind === "function" || kind === "resolver") code.add(address);
  }
  const opened = await openFile(stripped!, userFolders());
  if ("problem" in opened) throw new Error(`${stripped}: ${opened.problem}`);
  const { image, saveAnalysis } = opened;
  for (const _ of image.functions.discover());
  const before = performance.now();
  const known = image.known.all;
  const time = performance.now() - before;
  await saveAnalysis();
  let right = 0;
  const wrong: string[] = [];
  for (const [at, { names: found, library, by }] of known) {
    const real = names.get(at);
    if (!real) continue;
    if (!found.some((name) => real.has(clean(name)))) wrong.push(`0x${at.toString(16)} ${found[0]}, of ${library?.name} ${library?.version} by its ${by}, is ${[...real][0]}`);
    else if (code.has(at)) right++;
  }
  const libraries = Map.groupBy(known.values(), ({ library }) => (library ? `${library.name} ${library.version}` : "not in a library"));
  console.log(`${stripped}: ${right} of ${code.size} functions, ${wrong.length} wrong, ${time.toFixed(0)} ms`);
  for (const [library, parts] of [...libraries].sort(([, a], [, b]) => b.length - a.length)) console.log(`  ${library}: ${parts.length}`);
  for (const line of wrong.slice(0, SHOWN)) console.log(`  wrong: ${line}`);
}
