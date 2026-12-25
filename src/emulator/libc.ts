import { join } from "node:path";

/** The libc that emulated programs use, which `libc/build.sh` makes. Its functions are the ones of musl. */
export const readLibc = (): Promise<Uint8Array> => Bun.file(join(import.meta.dir, "libc/libc.so")).bytes();
