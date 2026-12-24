/**
 * Makes the types of libc: `bun tools/libc-types/build.ts <file to write>`, with zig 0.17.
 *
 * It writes an empty body for each function of the headers and compiles that with debug information, so
 * gander reads the result as any other program with DWARF.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Node {
  kind: string; name?: string;
  /** The name of its symbol. */
  mangledName?: string;
  type?: { qualType: string }; inner?: Node[]; variadic?: boolean;
}

const FLAGS = ["-target", "x86_64-linux-gnu.2.38", "-D_GNU_SOURCE", "-w"];
/** `__default` cannot lose its underscores. */
const KEYWORDS = new Set(["auto", "break", "case", "char", "const", "default", "do", "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline", "int", "long", "register", "restrict", "return", "short", "signed", "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned", "void", "volatile", "while"]);

const output = process.argv[2]!;
const headers = join(import.meta.dir, "headers.h");
const folder = await mkdtemp(join(tmpdir(), "libc-types-"));
try {
  const dump = Bun.spawn(["zig", "cc", ...FLAGS, "-fsyntax-only", "-Xclang", "-ast-dump=json", "-x", "c", headers], { stdout: "pipe", stderr: "ignore" });
  const { inner: declarations } = await new Response(dump.stdout).json() as Node & { inner: Node[] };
  const functions = declarations.filter(({ kind }) => kind === "FunctionDecl");
  const inlined = new Set(functions.filter(({ inner }) => inner?.some(({ kind }) => kind === "CompoundStmt")).map(({ name }) => name));
  // The last declaration of a name counts, and the first name of each symbol: sched_yield, and not pthread_yield.
  const byName = new Map(functions.filter(({ name }) => !inlined.has(name)).map((node) => [node.name!, node]));
  const bodies = new Map([...byName.values()].reverse().map((node) => [node.mangledName!, writeBody(node)]));

  const source = join(folder, "libc.c");
  await Bun.write(source, `#include "${headers}"\n#pragma clang diagnostic ignored "-Weverything"\n${[...bodies.values()].join("\n")}\n`);
  const object = join(folder, "libc.o");
  await run("zig", "cc", ...FLAGS, "-O0", "-g", "-fno-builtin", "-fno-sanitize=all", "-fno-asynchronous-unwind-tables", "-fvisibility=hidden", `-ffile-prefix-map=${folder}=/libc`, "-c", source, "-o", object);
  // Without the libraries that zig cc adds. What is left out is only the names of the bodies.
  await run("zig", "ld.lld", "-shared", "--discard-all", "--compress-debug-sections=zlib", object, "-o", output);
  console.log(`${bodies.size} functions, ${Bun.file(output).size} bytes`);
} finally {
  await rm(folder, { recursive: true });
}

async function run(...command: string[]): Promise<void> {
  if ((await Bun.spawn(command, { stderr: "inherit" }).exited) !== 0) throw new Error(`${command.slice(0, 2).join(" ")} failed`);
}

function writeBody({ name, type, inner = [], variadic }: Node): string {
  const parameters = inner.filter(({ kind }) => kind === "ParmVarDecl").map((parameter, i) => {
    const short = parameter.name?.replace(/^_+/, "") ?? `a${i + 1}`;
    return `${typeText(parameter.type!.qualType)} ${KEYWORDS.has(short) ? `_${short}` : short}`;
  });
  if (variadic) parameters.push("...");
  const { qualType } = type!;
  const returns = qualType.slice(0, qualType.indexOf("("));
  return `#undef ${name}\n__typeof__(${returns}) ${name}(${parameters.join(", ") || "void"}) { for (;;); }`;
}

/** clang writes the type inside a va_list, which a program cannot name. */
function typeText(type: string): string {
  return type === "struct __va_list_tag *" ? "va_list" : `__typeof__(${type})`;
}
