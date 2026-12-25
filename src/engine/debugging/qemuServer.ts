import { join, resolve } from "node:path";
import type { QemuProgram } from "../../debugger/index.ts";
import type { Image } from "../../loaders/index.ts";
import { resolveInside } from "../project/resolveInside.ts";
import { userFolders } from "../storage/folders.ts";

/** The program of an image, for QEMU. `places`: where its libraries can be. The first one that has the loader of the program is its system. */
export async function qemuProgram(image: Image, path: string, places: readonly string[], { words = "", input = null, variables = [], peers = [], record = null, results = null }: Partial<Pick<QemuProgram, "words" | "input" | "variables" | "peers" | "record" | "results">> = {}): Promise<QemuProgram> {
  const { interpreter } = image.details.elf;
  const loaders = interpreter === null ? [] : await Promise.all(places.map((place) => resolveInside(place, interpreter)));
  const system = places[loaders.findIndex((loader) => typeof loader === "string")];
  return { path: resolve(path), words, input: input && resolve(input), variables, peers: peers.map((peer) => ({ ...peer, file: resolve(peer.file) })), loader: interpreter, system: system === undefined ? null : resolve(system), temporary: join(userFolders().cache, "running"), record, results };
}

/** What the user typed: `qemu` with the arguments of the program, or a server. */
export async function readServer(text: string, image: Image, path: string, places: readonly string[]): Promise<string | QemuProgram> {
  const [, words] = /^qemu(?:\s+(.*))?$/s.exec(text.trim()) ?? [];
  return /^qemu(\s|$)/.test(text.trim()) ? qemuProgram(image, path, places, { words }) : text;
}
