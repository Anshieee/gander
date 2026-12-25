import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { openDecoder } from "../../src/decoder/index.ts";
import { LIBRARY_FILE, writeLibrary } from "../../src/engine/known/libraryFile.ts";
import { makeLibrary } from "../../src/engine/known/makeLibrary.ts";
import { readArchive } from "../../src/loaders/index.ts";
import { get, type Source } from "./sources.ts";

/** Downloads each source of a list and writes what gander learns from it: `bun tools/known-libraries/build.ts sources.jsonl folder`. What is there already is not done again. */
const [list, folder, one] = process.argv.slice(2);
const AT_ONCE = 5;

type Listed = Omit<Source, "files"> & { files: string };

const pathOf = ({ name, url }: Listed) => join(folder!, `${new Bun.CryptoHasher("sha256").update(`${name} ${url}`).digest("hex").slice(0, 24)}${LIBRARY_FILE}`);
/** Says that a package has nothing for gander. */
const nothing = (path: string) => `${path}.none`;

async function build(source: Listed): Promise<string> {
  const answer = await get(source.url);
  if (!answer) return "it cannot be downloaded";
  const place = await mkdtemp(join(folder!, "package-"));
  try {
    let bytes: Uint8Array = await answer.bytes();
    // A package of Debian is an archive with a tar in it.
    if (new TextDecoder("latin1").decode(bytes.subarray(0, 8)) === "!<arch>\n") for (const member of readArchive(bytes)) if (member.name.startsWith("data.tar")) { bytes = member.bytes; break; }
    await Bun.write(join(place, "package"), bytes);
    const files = join(place, "files");
    await mkdir(files);
    await Bun.$`tar --ignore-zeros -xf ${join(place, "package")} -C ${files} ${["*.a", "*.o", "*.rlib"].flatMap((ends) => ["--include", ends])}`.quiet().nothrow();
    const wanted = new RegExp(source.files);
    // A library for 32 bits or for a profiler has the same names.
    const found = (await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: files, dot: true }))).filter((file) => wanted.test(file) && !/(_p|_g)\.a$|\/(32|x32|lib32|libx32)\//.test(file)).sort();
    const library = makeLibrary(source, await Promise.all(found.map((file) => Bun.file(join(files, file)).bytes())), await openDecoder());
    if (!library) {
      await Bun.write(nothing(pathOf(source)), "");
      return `no code in ${found.length} files`;
    }
    await writeLibrary(pathOf(source), library);
    return `${library.parts.length} parts of ${found.length} files`;
  } finally {
    await rm(place, { recursive: true, force: true });
  }
}

if (one !== undefined) {
  const source = JSON.parse(one) as Listed;
  console.log(`${source.name} ${source.version}: ${await build(source).catch((error: Error) => `failed: ${error.message}`)}  ${source.url}`);
} else {
  await mkdir(folder!, { recursive: true });
  const left = (await Bun.file(list!).text()).trim().split("\n").filter((line) => {
    const path = pathOf(JSON.parse(line) as Listed);
    return !existsSync(path) && !existsSync(nothing(path));
  });
  // Each one has its own process, because some packages need gigabytes of memory.
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let line = left.shift(); line; line = left.shift()) await Bun.spawn([process.execPath, import.meta.path, list!, folder!, line], { stdout: "inherit", stderr: "inherit" }).exited;
  }));
}
