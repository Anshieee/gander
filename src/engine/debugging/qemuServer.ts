import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { QemuProgram } from "../../debugger/index.ts";
import type { Image } from "../../loaders/index.ts";

/** The program of an image, for QEMU. `places`: where its libraries can be. The first one that has the loader of the program is its system. */
export function qemuProgram(image: Image, path: string, places: readonly string[], words = "", input: string | null = null): QemuProgram {
  const { interpreter } = image.details.elf;
  const system = interpreter === null ? undefined : places.find((place) => existsSync(join(place, interpreter)));
  return { path: resolve(path), words, input: input && resolve(input), loader: interpreter, system: system === undefined ? null : resolve(system) };
}

/** What the user typed: `qemu` with the arguments of the program, or a server. */
export function readServer(text: string, image: Image, path: string, places: readonly string[]): string | QemuProgram {
  const [, words] = /^qemu(?:\s+(.*))?$/s.exec(text.trim()) ?? [];
  return /^qemu(\s|$)/.test(text.trim()) ? qemuProgram(image, path, places, words) : text;
}
