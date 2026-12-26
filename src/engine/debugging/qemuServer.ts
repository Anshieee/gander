import { join, resolve } from "node:path";
import type { QemuProgram } from "../../debugger/index.ts";
import type { Image } from "../../loaders/index.ts";
import { resolveInside } from "../project/resolveInside.ts";
import { userFolders } from "../storage/folders.ts";

/** The program of an image, for QEMU. `places`: where its libraries can be. The first one that has the loader of the program is its system. */
export async function qemuProgram(image: Image, path: string, places: readonly string[], { words = "", input = null, variables = [], peers = [], isRoot = false, record = null, results = null, onOutput = null }: Partial<Pick<QemuProgram, "words" | "input" | "variables" | "peers" | "isRoot" | "record" | "results" | "onOutput">> = {}): Promise<QemuProgram> {
  const { interpreter } = image.details.elf;
  const system = await findSystem(places, interpreter === null ? OF_A_SYSTEM : [interpreter]);
  return { path: resolve(path), words, input: input && resolve(input), variables, peers: peers.map((peer) => ({ ...peer, files: peer.files.map((file) => resolve(file)) })), isRoot, loader: interpreter, system: system === undefined ? null : resolve(system), temporary: join(userFolders().cache, "running"), record, results, onOutput };
}

/** A static program has no loader, and it still reads files of its system and starts its programs. */
const OF_A_SYSTEM = ["/lib64/ld-linux-x86-64.so.2", "/etc", "/bin"];

async function findSystem(places: readonly string[], signs: readonly string[]): Promise<string | undefined> {
  const has = await Promise.all(places.map(async (place) => (await Promise.all(signs.map((sign) => resolveInside(place, sign)))).some((found) => found !== null)));
  return places[has.indexOf(true)];
}

/** What the user typed: `qemu` with the arguments of the program, or a server. */
export async function readServer(text: string, image: Image, path: string, places: readonly string[]): Promise<string | QemuProgram> {
  const [, words] = /^qemu(?:\s+(.*))?$/s.exec(text.trim()) ?? [];
  return /^qemu(\s|$)/.test(text.trim()) ? qemuProgram(image, path, places, { words }) : text;
}
