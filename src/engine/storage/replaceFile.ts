import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";

/** Writes a whole file in one step, because another gander can have the same one open. */
export async function replaceFile(path: string, content: Uint8Array | string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}`;
  try {
    await Bun.write(temporary, content);
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
