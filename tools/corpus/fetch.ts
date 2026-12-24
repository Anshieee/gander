import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Downloaded, type Entry, pathOf } from "./manifest.ts";

const AT_ONCE = 8;

/** Downloads the files that the cache does not have. Gives a problem for each one that it cannot get. */
export async function fetchMissing(entries: readonly Entry[]): Promise<Map<Entry, string>> {
  const problems = new Map<Entry, string>();
  const missing: Downloaded[] = [];
  for (const entry of entries) if (entry.kind === "downloaded" && !(await Bun.file(pathOf(entry)).exists())) missing.push(entry);
  // One download gives all the files of a package.
  const packages = [...Map.groupBy(missing, ({ url }) => url)];
  if (packages.length > 0) console.error(`downloading ${missing.length} files`);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = packages.pop(); next; next = packages.pop()) {
      const [url, wanted] = next;
      const folder = await mkdtemp(join(tmpdir(), "gander-corpus-"));
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`the server answers ${response.status}`);
        const archive = join(folder, "archive");
        await Bun.write(archive, response);
        for (const entry of wanted) await keep(entry, entry.member === undefined ? archive : await extract(archive, entry.member, folder));
      } catch (error) {
        for (const entry of wanted) problems.set(entry, (error as Error).message);
      } finally {
        await rm(folder, { recursive: true });
      }
    }
  }));
  return problems;
}

/** Takes one file out of a package. bsdtar reads the formats of all the systems, but a .deb has another archive inside. */
async function extract(archive: string, member: string, folder: string): Promise<string> {
  const names = (await tar(["-tf", archive])).toString().split("\n");
  const inner = names.find((name) => name.startsWith("data.tar"));
  let from = archive;
  if (inner) await Bun.write(from = join(folder, "data"), await tar(["-xOf", archive, inner]));
  const list = inner ? (await tar(["-tf", from])).toString().split("\n") : names;
  const name = list.find((name) => name.replace(/^\.?\//, "") === member);
  if (!name) throw new Error(`the package does not have ${member}`);
  const out = join(folder, "member");
  // The name is a pattern for tar, and names can have these.
  await Bun.write(out, await tar(["-xOf", from, name.replace(/[\\*?[\]]/g, "\\$&")]));
  return out;
}

async function tar(args: string[]): Promise<Buffer> {
  const child = Bun.spawn([process.platform === "darwin" ? "/usr/bin/tar" : "bsdtar", ...args], { stdout: "pipe", stderr: "ignore" });
  return Buffer.from(await new Response(child.stdout).arrayBuffer());
}

async function keep(entry: Downloaded, path: string): Promise<void> {
  const hash = new Bun.CryptoHasher("sha256").update(await Bun.file(path).bytes()).digest("hex");
  if (hash !== entry.sha256) throw new Error(`it is another file now, with the hash ${hash}`);
  const place = pathOf(entry);
  await mkdir(dirname(place), { recursive: true });
  await Bun.write(`${place}.part`, Bun.file(path));
  await rename(`${place}.part`, place);
}
