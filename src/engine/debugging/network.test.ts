import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Peer } from "../../debugger/index.ts";
import { imageName } from "../../debugger/qemu/startQemu.ts";
import { NETWORK } from "../../debugger/testServer.ts";
import { LibraryStore } from "./libraryStore.ts";
import { qemuProgram } from "./qemuServer.ts";
import { runProgram } from "./runProgram.ts";
import { openProgram } from "./testProgram.ts";

const folder = await mkdtemp(join(tmpdir(), "gander-"));
afterAll(() => rm(folder, { recursive: true }));

// This needs the real QEMU, which `gander run` builds the first time.
const hasQemu = Bun.which("docker") !== null && (await Bun.$`docker image inspect ${await imageName()}`.quiet().nothrow()).exitCode === 0;

async function lastStop(words: string, peers: readonly Omit<Peer, "file">[], { size = 20000, seconds = 60, isRoot = false } = {}) {
  const file = join(folder, `${size}`);
  await Bun.write(file, "answer".padEnd(size, "."));
  const open = await openProgram(NETWORK);
  const program = await qemuProgram(open.image, NETWORK, [folder], { words, isRoot, peers: peers.map((peer) => ({ ...peer, file })) });
  const at = open.names.find("answer")[0]!;
  const stops = await runProgram(open, NETWORK, program, async () => null, new LibraryStore(folder), { places: words === "server" ? [{ text: "answer", address: at }] : [], condition: null, reads: [], stops: 9, seconds }, () => {});
  if ("problem" in stops) throw new Error(stops.problem);
  const { stopped, output, notes } = stops.at(-1)!;
  return { count: stops.length, stopped, output, notes };
}

test.skipIf(!hasQemu)("a server of UDP gets the file as one message, and its answer can come from another port", async () => {
  const send = [{ kind: "send", port: 6969 }] as const;
  const [user, root] = await Promise.all([lastStop("server", send), lastStop("server", send, { isRoot: true })]);
  const notes = ["gander ended it when it waited for more after its answer to --send"];
  // The process that answers is a stop too, so gander still follows it.
  expect(user).toMatchObject({ count: 2, output: ["20000 bytes, user the same"], notes });
  expect(root).toMatchObject({ count: 2, output: ["20000 bytes, user changed"], notes });
}, 30_000);

test.skipIf(!hasQemu)("a client of UDP gets the file as one message", async () => {
  expect(await lastStop("client", [{ kind: "serve", port: 5353 }])).toEqual({ count: 1, stopped: "it ended with 0", output: ["20000 bytes: answer"], notes: [] });
}, 30_000);

test.skipIf(!hasQemu)("the last stop says which files nobody got", async () => {
  const { notes } = await lastStop("nothing", [{ kind: "send", port: 6969 }, { kind: "serve", port: 80 }], { seconds: 1 });
  expect(notes).toEqual(["gander ended it after 1 s. --seconds gives it more", "nothing listened at the port 6969, so nobody got the file of --send", "nothing connected to 127.0.0.1:80, so nobody got the file of --serve"]);
}, 30_000);
