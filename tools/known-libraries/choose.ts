import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Library, Part } from "../../src/engine/known/library.ts";
import { LIBRARY_FILE, readLibrary } from "../../src/engine/known/libraryFile.ts";
import { indexShelf } from "../../src/engine/known/shelf.ts";

/** Takes from a folder the libraries that have something new, and makes the shelf of gander: `bun tools/known-libraries/choose.ts from to`. */
const [from, to] = process.argv.slice(2);
/** Less than this can also come from a version that is almost the same. */
const NEW = 0.05;
/** All static programs have one of these, so each update counts, also when only `malloc` changed. */
const LIBC = ["glibc", "musl", "uClibc", "dietlibc"];
/** A shorter function does not tell versions apart. */
const LONG = 24;

const versionOf = ({ version }: { version: string | null }) => version ?? "";
const files = await Array.fromAsync(new Bun.Glob(`*${LIBRARY_FILE}`).scan({ cwd: from!, absolute: true }));
const longParts = (library: Library) => library.parts.filter(({ kind, fixed }: Part) => kind === "code" && fixed >= LONG);

const names = new Map<string, { path: string; version: string }[]>();
for (const path of files) {
  const library = readLibrary(path)!;
  names.set(library.name, [...(names.get(library.name) ?? []), { path, version: versionOf(library) }]);
}
await rm(to!, { recursive: true, force: true });
await mkdir(to!, { recursive: true });
let [count, size] = [0, 0];
for (const [name, all] of [...names].sort(([a], [b]) => a.localeCompare(b))) {
  const hashes = new Set<number>();
  let kept = 0;
  for (const { path, version } of all.sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }))) {
    const own = longParts(readLibrary(path)!).map(({ hash }) => hash);
    const isNew = own.filter((hash) => !hashes.has(hash)).length;
    if (isNew === 0 || (!LIBC.includes(name) && isNew < own.length * NEW)) continue;
    for (const hash of own) hashes.add(hash);
    let file = join(to!, `${name} ${version}`.replaceAll(/[^\w.+~-]+/g, "-") + LIBRARY_FILE);
    while (await Bun.file(file).exists()) file = file.replace(LIBRARY_FILE, `-more${LIBRARY_FILE}`);
    await cp(path, file);
    kept++;
    size += Bun.file(file).size;
  }
  count += kept;
  console.log(`${name}: ${kept} of ${all.length}`);
}
await indexShelf(to!);
console.log(`${count} libraries, ${(size / 1e6).toFixed(1)} MB, and ${(Bun.file(join(to!, "index")).size / 1e6).toFixed(1)} MB for the index`);
