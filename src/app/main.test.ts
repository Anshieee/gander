import { afterAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { toText } from "./output.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-app-"));
afterAll(() => rm(folder, { recursive: true }));
const NETWORK = join(import.meta.dir, "../../tests/fixtures/elf/network.so");
const RECORDS = join(import.meta.dir, "../../tests/fixtures/elf/records");
const CRASH = join(import.meta.dir, "../../tests/fixtures/elf/crash");

async function gander(...args: string[]) {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, "main.ts"), ...args], {
    env: { ...process.env, XDG_CACHE_HOME: folder, XDG_DATA_HOME: folder }, stdout: "pipe", stderr: "pipe",
  });
  const [out, error, code] = await Promise.all([text(run.stdout), text(run.stderr), run.exited]);
  return { out, error, code };
}

test("one command has what is needed to understand a function", async () => {
  await gander("comment", NETWORK, "0x187c", "no socket", "--agent", "--reason", "a test");
  const { out } = await gander("function", NETWORK, "dial", "--json");
  const [dial] = JSON.parse(out).function;
  expect(dial).toMatchObject({
    signature: "int dial(const char *host, const char *port)", source: "/src/network.c:13",
    usedBy: ["call main+0x10", "pointer .got.plt+0x18"], strings: [], leftOut: [],
  });
  expect(dial.calls).toContain("import int socket(int domain, int type, int protocol)");
  expect(dial.code).toContain("0x1869  mov edi, dword ptr [r14 + 4]                ; addrinfo->ai_family; domain");
  expect(dial.code).toContain(`0x187c  test eax, eax                               ; comment: "no socket"`);
});

test("a function that never returns says so, and so does each call to one", async () => {
  const [tell] = JSON.parse((await gander("function", CRASH, "tell", "--json")).out).function;
  expect(tell.returns).toBe("never");
  expect(tell.code.filter((line: string) => line.includes("never returns"))).toEqual([tell.code.at(-1)]);
  expect(JSON.parse((await gander("function", CRASH, "put", "--json")).out).function[0].returns).toBeNull();
});

test("data without a name is there too", async () => {
  const [main] = JSON.parse((await gander("function", RECORDS, "0x1001850", "--json")).out).function;
  expect(main.data).toEqual(["0x1003db0 (no name)"]);
  expect(main.code).toContain("0x100188e  lea rdi, [rip + 0x251b]                     ; 0x1003db0; ptr");
});

test("a text leads to the code that uses it", async () => {
  const { strings } = JSON.parse((await gander("strings", RECORDS, "ITEMS", "--json")).out);
  expect(strings).toEqual([{ address: "0x100068c", text: "%s: %d items\n", usedBy: [expect.stringMatching(/^address main\+0x/)] }]);
});

test("an answer with nothing says where else to look, and a long text is only whole in JSON", async () => {
  expect((await gander("strings", RECORDS, "KRT2")).out).toContain("(nothing. A text that the code writes");
  expect(toText([{ text: "a".repeat(400), none: null }])).toBe(`text\n${"a".repeat(300)}... (400 letters. --json has all)`);
});

test("a place of an answer works as an address", async () => {
  const [at, place, section] = await Promise.all(["0x187c", "dial+108", ".text+0x6c"].map(async (where) => (await gander("bytes", NETWORK, where, "4")).out));
  expect(place).toContain("0x1870");
  expect(place).toBe(at!);
  expect(section).toBe(at!);
  expect((await gander("code", NETWORK, "dial+110-2", "1")).out).toBe((await gander("code", NETWORK, "0x187c", "1")).out);
  expect((await gander("bytes", NETWORK, ".got.plt", "8")).out).toBe((await gander("bytes", NETWORK, ".got.plt+0", "8")).out);
  expect(JSON.parse((await gander("function", NETWORK, "dial+0x6c", "--json")).out).function[0].name).toBe("dial");
  expect((await gander("bytes", NETWORK, "nothing+4")).error).toContain("there is nothing at nothing+4");
});

test("a limit says how many rows are left", async () => {
  const all = JSON.parse((await gander("functions", NETWORK, "--json")).out);
  expect(all.more).toBe(0);
  const { out } = await gander("functions", NETWORK, "--limit", "3", "--skip", "2", "--json");
  expect(JSON.parse(out)).toMatchObject({ functions: all.functions.slice(2, 5), more: all.functions.length - 5 });
  expect((await gander("imports", NETWORK, "--limit", "4")).error).toBe("(6 more. --skip 4 shows them)\n");
  expect((await gander("imports", NETWORK, "--limit", "2.5")).error).toContain("--limit needs a whole number over 0");
});

test("the code of a function comes in parts, and the rest of the answer only with the first one", async () => {
  const read = async (...args: string[]) => JSON.parse((await gander("function", NETWORK, "dial", "--json", ...args)).out);
  const [all, first, next] = await Promise.all([read(), read("--limit", "5"), read("--skip", "5", "--limit", "3")]);
  expect(first.more).toBe(all.function[0].code.length - 5);
  expect(first.function[0]).toEqual({ ...all.function[0], code: all.function[0].code.slice(0, 5) });
  expect(next.function).toEqual([{ address: "0x1810", name: "dial", code: all.function[0].code.slice(5, 8) }]);
});

test("what a command does not use is an error, and says what to do", async () => {
  const problem = async (...args: string[]) => (await gander(...args)).error;
  expect(await Promise.all([
    problem("functions", NETWORK, "--at", "main"), problem("function", NETWORK, "dial", "5"), problem("function", NETWORK), problem(NETWORK, "function", "dial"),
    problem("function", "dial", NETWORK), problem("crash", NETWORK, "nothing.txt"), problem("functions", folder), problem("strngs", NETWORK),
  ])).toEqual([
    expect.stringContaining("functions has no option --at. It is for run."), expect.stringContaining("5 is too much for function: gander function <file> <function>"),
    expect.stringContaining("function needs more: gander function <file> <function>"), `the command goes first: gander function ${NETWORK} dial\n`,
    `there is no file dial. The file goes first: gander function ${NETWORK} dial\n`, "there is no file nothing.txt\n", expect.stringContaining("it is a folder"),
    "there is no command or file strngs. Did you mean strings?\n",
  ]);
});

test("the skill leads to the guide and does not touch the skills of others", async () => {
  const skills = join(folder, "skills");
  const file = join(skills, "gander/SKILL.md");
  expect((await gander("skill", "setup", skills)).code).toBe(0);
  expect(await readFile(file, "utf8")).toContain("follow the guide it prints");
  expect((await gander("skill", "remove", skills)).code).toBe(0);
  expect(existsSync(skills)).toBe(true);
  expect(existsSync(join(skills, "gander"))).toBe(false);

  await mkdir(join(skills, "gander"));
  await writeFile(file, "mine");
  for (const action of ["setup", "remove"]) expect((await gander("skill", action, skills)).code).toBe(1);
  expect(await readFile(file, "utf8")).toBe("mine");
});

test("marks say what is left to read", async () => {
  await gander("mark", RECORDS, "0x1001a7b", "suspicious", "the", "count", "can", "be", "8");
  await gander("mark", RECORDS, "0x1001a20", "reviewed", "--agent", "--reason", "less than 32");
  expect(JSON.parse((await gander("marks", RECORDS, "--json")).out).marks).toEqual([
    { address: "0x1001a20", name: "sub_1001a20", mark: "reviewed", by: "agent", why: "less than 32" },
    { address: "0x1001a60", name: "sub_1001a60", mark: "suspicious", by: "user", why: "the count can be 8" },
  ]);
  expect(JSON.parse((await gander("marks", RECORDS, "unmarked", "--json")).out).marks).toHaveLength(5);
  expect((await gander("mark", RECORDS, "0x1001a20", "good")).error).toContain("good is not a mark");
});

test("two recordings show only what is not the same", async () => {
  const bytes = await Bun.file(CRASH).bytes();
  const functions: { address: string; name: string }[] = JSON.parse((await gander("functions", CRASH, "--json")).out).functions;
  const offsetOf = (wanted: string) => Number(BigInt(functions.find(({ name }) => name === wanted)!.address) - code.address) + code.offset;
  const [mapping] = JSON.parse((await gander("mappings", CRASH, "--json")).out).mappings.filter(({ permissions }: { permissions: string }) => permissions.includes("x"));
  const code = { address: BigInt(mapping.address), offset: Number(mapping.fileOffset) };
  const write = async (name: string, blocks: number[][]) => {
    const head = new Bun.CryptoHasher("sha256").update(bytes.subarray(0, 4096)).digest("hex");
    await writeFile(join(folder, name), JSON.stringify({ gander: "recording", version: 2, calls: [], lostCalls: 0, files: [{ path: "/a", size: bytes.length, head, blocks }] }));
    return join(folder, name);
  };
  const good = await write("good.run", [[offsetOf("main"), 1, 1], [offsetOf("put"), 1, 7], [offsetOf("tell"), 1, 1]]);
  const bad = await write("bad.run", [[offsetOf("main"), 1, 1], [offsetOf("put"), 1, 2]]);
  expect(JSON.parse((await gander("ran", CRASH, good, bad, "--json")).out).ran).toMatchObject([
    { difference: `function only in ${good}`, where: "tell", first: 1, second: 0 },
    { difference: "other number of times", where: "put", first: 7, second: 2 },
  ]);
  expect((await gander("ran", NETWORK, good)).error).toContain("has no code of this file. It has a");
});
