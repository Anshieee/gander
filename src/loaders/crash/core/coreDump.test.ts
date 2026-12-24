import { expect, test } from "bun:test";
import { basename, join } from "node:path";
import { CoreDump } from "./coreDump.ts";

const FILES = 0x46494c45;
const SIGNAL = 0x53494749;
const START = 6;

const open = async (name: string) => Bun.gunzipSync(await Bun.file(join(import.meta.dir, "../../../../tests/fixtures/core", `${name}.core.gz`)).bytes());

/** Where each note with this type starts, and its contents. All of them are in the first segment. */
function notesOf(bytes: Uint8Array, type: number): { at: number; contents: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const segment = Number(view.getBigUint64(32, true));
  const start = Number(view.getBigUint64(segment + 8, true));
  const end = start + Number(view.getBigUint64(segment + 32, true));
  const notes: { at: number; contents: number }[] = [];
  for (let at = start; at < end;) {
    const contents = at + 12 + ((view.getUint32(at, true) + 3) & ~3);
    if (view.getUint32(at + 8, true) === type) notes.push({ at, contents });
    at = contents + ((view.getUint32(at + 4, true) + 3) & ~3);
  }
  return notes;
}

/** A core dump without what Linux 3.7 added. */
function makeOld(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const old = new Uint8Array(bytes);
  for (const type of [FILES, SIGNAL]) for (const { at } of notesOf(old, type)) new DataView(old.buffer).setUint32(at + 8, 0, true);
  return old;
}

const read = (bytes: Uint8Array) => CoreDump.read(bytes) as CoreDump;
/** The kernel has the whole path of the program, and the program only the one that started it. */
const withName = <T extends { path: string } | null>(file: T) => file && { ...file, path: basename(file.path) };

/** A core dump with one note and nothing else. */
function coreWithNote(owner: string): Uint8Array {
  const bytes = new Uint8Array(64 + 56 + 12 + 12 + 336);
  const view = new DataView(bytes.buffer);
  bytes.set(Buffer.from("\x7fELF\x02\x01\x01", "latin1"));
  view.setUint16(16, 4, true);
  view.setUint16(18, 62, true);
  view.setBigUint64(32, 64n, true);
  view.setUint16(54, 56, true);
  view.setUint16(56, 1, true);
  view.setUint32(64, 4, true);
  view.setBigUint64(72, 120n, true);
  view.setBigUint64(96, BigInt(bytes.length - 120), true);
  view.setUint32(120, owner.length + 1, true);
  view.setUint32(124, 336, true);
  view.setUint32(128, 1, true);
  bytes.set(Buffer.from(owner), 132);
  return bytes;
}

test("a core dump of another system says which one it is from", () => {
  expect(CoreDump.read(coreWithNote("FreeBSD"))).toEqual({ problem: "the core dump is from FreeBSD, and only those of Linux are supported" });
  expect(CoreDump.read(coreWithNote("NetBSD-CORE"))).toEqual({ problem: "the core dump is from NetBSD, and only those of Linux are supported" });
});

test("a core dump of Linux before 3.7 has the same files and signal as a new one", async () => {
  for (const name of ["program", "threads", "small"]) {
    const bytes = await open(name);
    const now = read(bytes);
    const old = read(makeOld(bytes));
    expect(now.modules.length).toBeGreaterThan(2);
    expect(old.modules.map(withName)).toEqual(now.modules.map(withName));
    expect(old.regions.map(({ file }) => withName(file))).toEqual(now.regions.map(({ file }) => withName(file)));
    expect(old.signal).toEqual({ number: 11, code: 0, address: null });
  }
});

test("a core dump without the path of the program has the name that the system knows", async () => {
  const bytes = makeOld(await open("threads"));
  const view = new DataView(bytes.buffer);
  const { contents } = notesOf(bytes, START)[0]!;
  for (let at = contents; view.getBigUint64(at, true) !== 0n; at += 16) if (view.getBigUint64(at, true) === 31n) view.setBigUint64(at, 1n, true);
  expect(read(bytes).modules[0]!.path).toBe("threads");
});

test("a list of files that never ends gives each file once", async () => {
  const bytes = makeOld(await open("threads"));
  const view = new DataView(bytes.buffer);
  const { modules } = read(bytes);
  // The last link_map is the one of the dynamic linker. It goes back to the one before.
  const last = modules.at(-1)!;
  let changed = 0;
  for (let at = 0; at + 40 <= bytes.length; at += 8) {
    if (view.getBigUint64(at, true) !== last.start || view.getBigUint64(at + 24, true) !== 0n || view.getBigUint64(at + 16, true) <= last.start || view.getBigUint64(at + 16, true) >= last.end) continue;
    const before = view.getBigUint64(at + 32, true);
    if (before === 0n) continue;
    view.setBigUint64(at + 24, before, true);
    changed++;
  }
  expect(changed).toBeGreaterThan(0);
  expect(read(bytes).modules).toEqual(modules);
});

test("a small file has its first page two times in memory, and it is one module", async () => {
  expect(read(await open("small")).modules.map(({ path }) => basename(path))).toEqual(["small", "libc.so.6", "libsmall.so", "ld-linux-x86-64.so.2"]);
});
