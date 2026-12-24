import { join } from "node:path";
import { type DebugInfo, type Import, loadImage, readDebugInfo } from "../../loaders/index.ts";

/** The libraries that glibc is made of. */
const GLIBC = /^(?:lib(?:c|m|pthread|dl|rt|resolv|util|anl|crypt)|ld-linux-x86-64)\.so\b/;

let reading: Promise<DebugInfo> | undefined;

/** The functions and types of libc, which `tools/libc-types` makes from its headers. */
export function readLibc(): Promise<DebugInfo> {
  return (reading ??= Bun.file(join(import.meta.dir, "libc-x86_64.elf")).bytes().then((bytes) => {
    const loaded = loadImage(bytes);
    if (loaded.kind === "unsupported") throw new Error(loaded.reason);
    return readDebugInfo(loaded.image, bytes);
  }));
}

/**
 * Which imports come from libc. A program for glibc says so for each one. Another libc, such as musl, has
 * the same functions, and then the file does not say where any of them is.
 */
export function findLibcImports(imports: readonly Import[]): (imported: Import) => boolean {
  const isGlibc = ({ from }: Import) => from.kind === "named" && GLIBC.test(from.library);
  const usesGlibc = imports.some(isGlibc);
  return (imported) => (usesGlibc ? isGlibc(imported) : imported.from.kind === "any");
}
