import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashOf } from "../storage/hash.ts";

/** What `zig cc` has and a plain clang does not is the headers of libc for Linux. */
const DEFAULT = "zig cc";
const FLAGS = ["-target", "x86_64-linux-gnu", "-std=gnu23", "-D_GNU_SOURCE", "-w", "-fno-color-diagnostics", "-fno-caret-diagnostics"];
/** Without the last one, the compiler leaves out the types that no function uses. */
const COMPILE = ["-c", "-g", "-O0", "-fno-builtin", "-fno-sanitize=all", "-fno-asynchronous-unwind-tables", "-fno-eliminate-unused-debug-types"];

/** A declaration at the top of the source, from the syntax tree that clang writes. */
export interface SyntaxNode {
  kind: string;
  name?: string;
  tagUsed?: string;
  /** The record has its members here, and is not only announced. */
  completeDefinition?: boolean;
  /** The offsets are in bytes. A place without an offset is in no file, and `includedFrom` says that it is in a header. */
  loc: { offset?: number; includedFrom?: unknown };
  range: { begin: { offset?: number }; end: { offset?: number; tokLen?: number } };
}

const SOURCE = "declarations.c";
const OBJECT = "declarations.o";

/** The declarations of a source, which has a name for each part in `#line`. With errors, they are the ones that clang could read. */
export async function readSyntax(source: string): Promise<{ nodes: readonly SyntaxNode[]; errors: string } | { problem: string }> {
  return inFolder(source, async (folder) => {
    const read = await run(folder, ["-fsyntax-only", "-Xclang", "-ast-dump=json", SOURCE]);
    if ("problem" in read) return read;
    // zig also expects an object file, and says that it is missing. That is the only error without the name of a part.
    const errors = read.errors.split("\n").filter((line) => !line.startsWith(`${SOURCE}:`)).join("\n");
    return read.output === "" ? { problem: read.errors } : { nodes: (JSON.parse(read.output) as { inner: SyntaxNode[] }).inner, errors };
  });
}

/** What the object file of a source is known by. Another gander can give other flags, and then its object file is another one. */
export const objectKey = (source: string): Promise<string> => hashOf(new TextEncoder().encode([...FLAGS, ...COMPILE, source].join("\n")));

/** Compiles a source to an object file with debug information. */
export async function compile(source: string): Promise<Uint8Array<ArrayBuffer> | { problem: string }> {
  return inFolder(source, async (folder) => {
    const made = await run(folder, [...COMPILE, SOURCE, "-o", OBJECT]);
    if ("problem" in made) return made;
    return made.errors === "" ? Bun.file(join(folder, OBJECT)).bytes() : { problem: made.errors };
  });
}

async function inFolder<T>(source: string, work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "gander-c-"));
  try {
    await Bun.write(join(folder, SOURCE), source);
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true });
  }
}

/** `errors`: empty when it ended well. `problem`: there is no compiler. */
async function run(folder: string, flags: readonly string[]): Promise<{ output: string; errors: string } | { problem: string }> {
  const [program, ...first] = (process.env.GANDER_CC ?? DEFAULT).split(" ");
  if (!Bun.which(program!)) return { problem: `gander reads C with a compiler, and there is no ${program}. Install zig from https://ziglang.org/download, or put another clang in GANDER_CC` };
  const running = Bun.spawn([program!, ...first, ...FLAGS, ...flags], { cwd: folder, stdout: "pipe", stderr: "pipe" });
  const [output, text] = await Promise.all([new Response(running.stdout).text(), new Response(running.stderr).text()]);
  if ((await running.exited) === 0) return { output, errors: "" };
  return { output, errors: text.split("\n").filter((line) => line.includes("error:")).join("\n") || text.trim() || `${program} failed` };
}
