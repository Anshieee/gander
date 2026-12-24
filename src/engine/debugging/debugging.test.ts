import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROGRAM, serverCommand } from "../../debugger/testServer.ts";
import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import { analyzeImage, type OpenImage } from "../openImage.ts";
import type { FindFile } from "../crash/core/moduleFiles.ts";
import type { Resume, RunView } from "../run/run.ts";
import { DebugSession } from "./debugSession.ts";

async function openProgram(path: string): Promise<OpenImage> {
  const bytes = await Bun.file(path).bytes();
  const loaded = loadImage(bytes);
  if (loaded.kind !== "loaded") throw new Error(loaded.reason);
  return analyzeImage(await openDecoder(), loaded.image, await readDebugInfo(loaded.image, bytes), bytes);
}
const open = await openProgram(PROGRAM);
const functionNamed = (name: string) => open.functions.addresses(0, 100).find((start) => open.names.ofFunction(start) === name)!;

const folder = await mkdtemp(join(tmpdir(), "gander-"));
const log = join(folder, "log");
let run: DebugSession | null = null;
afterEach(async () => {
  await run?.stop();
  run = null;
  await Bun.file(log).delete().catch(() => {}); // a test can end before its server writes it
});
process.on("exit", () => void rm(folder, { recursive: true }));

/** The addresses are those of the program. */
const inProgram = (at: Address) => ({ path: PROGRAM, address: at });
const flat = (view: RunView) => ({ ...view, at: view.at && view.at.address });
const noFiles: FindFile = async () => null;

/** Starts a session whose name starts with the argument of the program. */
async function start(session: string, breakpoints: readonly Address[] = [], remote?: string) {
  const started = await DebugSession.start(open, PROGRAM, serverCommand(session, log, remote), breakpoints.map(inProgram), noFiles);
  if ("problem" in started) throw new Error(started.problem);
  run = started.run;
  return flat(started.view);
}

async function go(how: Resume | Resume["kind"]) {
  const view = await run!.resume(typeof how === "string" ? ({ kind: how } as Resume) : how);
  if (view === null || "problem" in view) throw new Error(view?.problem ?? "the connection ended");
  return flat(view);
}
const goTo = (at: bigint) => go({ kind: "runTo", at: inProgram(address(at)) });
const setBreakpoint = (at: Address, isOn: boolean) => run!.setBreakpoint(inProgram(at), isOn);
const registerOf = (view: Pick<RunView, "registers">, name: string) => view.registers.find(({ label }) => label === name);

/** What the server was asked, when it ends. */
async function readLog(): Promise<string[]> {
  while (!(await Bun.file(log).exists())) await Bun.sleep(20);
  return (await Bun.file(log).text()).split("\n");
}

test("a program starts at its entry point, and its addresses are those of the file", async () => {
  const view = await start("start");
  expect(view).toMatchObject({ kind: "process", at: open.image.entry, stopped: "it is paused", isBad: false, ended: false, steps: null });
  expect((await goTo(functionNamed("main"))).at).toBe(functionNamed("main"));
  const inMain = await goTo(0x12b2n);
  expect(registerOf(inMain, "rdi")).toMatchObject({ meaning: '"ready"', changed: true });
  expect((await go("step")).at).toBe(address(0x10c0n)); // the import stub
  expect((await go("step")).at).toBe(address(0x10c4n));
  expect((await go("step")).at).toBe(address(0x12b7n)); // all of puts, which is in another file
});

test("a step over runs what a call does, unless there is a breakpoint in it", async () => {
  await start("calls");
  await goTo(0x131cn); // the call to qsort, which calls `compare`
  await setBreakpoint(functionNamed("twice"), true);
  await go("step");
  await go("step");
  expect((await go("step")).at).toBe(functionNamed("twice"));
  await setBreakpoint(functionNamed("twice"), false);
  expect((await goTo(0x1321n)).at).toBe(address(0x1321n));
  const last = await go("run");
  expect(last).toMatchObject({ at: null, stopped: "it ended with 3", isBad: false, ended: true });
  expect(last.output).toBe("ready\n");
});

test("a program goes on from a breakpoint, and stops there the next time", async () => {
  const inSum = 0x124bn; // it calls itself twice
  await start("start-loop", [address(inSum)]);
  const depths = [await goTo(inSum), await go("run"), await go("run")].map((view) => registerOf(view, "rdi")!.value);
  expect(depths).toEqual(["0x2", "0x1", "0x0"]);
  expect((await go("run")).ended).toBe(true);
});

test("a step over a call to the same function ends in the same call", async () => {
  await start("start-over");
  await goTo(0x125bn);
  const over = await go("stepOver");
  expect(over.at).toBe(address(0x1260n));
  expect(registerOf(over, "rbx")!.value).toBe("0x2");
});

test("the calls of a deep recursion need more of the stack than the first pages", async () => {
  await start("deep", [address(0x124fn)]); // in the last call of `sum`
  const { calls } = await go("run");
  expect(calls).toHaveLength(503);
  expect(calls.slice(-3).map(({ where }) => where.replace(/\+.*/, ""))).toEqual(["sum", "main", "libc.so.6"]);
});

test("running to a place stops before it at a breakpoint, and keeps the one of that place", async () => {
  const at = address(0x122cn); // in `compare`, after its first call to `twice`
  await start("compare", [at, functionNamed("twice")]);
  expect((await goTo(at)).at).toBe(functionNamed("twice"));
  expect((await go("stepOver")).at).toBe(address(0x1218n));
  expect((await go("run")).at).toBe(at);
});

test("a signal stops the program, which gets it when it goes on", async () => {
  await start("signal", [functionNamed("on_signal")]);
  expect(await go("run")).toMatchObject({ at: null, stopped: "SIGUSR1, in libc.so.6", isBad: true });
  const inHandler = await go("run");
  expect(inHandler).toMatchObject({ at: functionNamed("on_signal"), stopped: "it is paused" });
  expect(registerOf(inHandler, "rdi")!.value).toBe("0xa"); // the number of Linux, and not the one of GDB
  expect((await go("run")).stopped).toBe("it ended with 3");
});

test("a bad access says which memory it was, and then the signal ends the program", async () => {
  await start("null");
  expect(await go("run")).toMatchObject({ at: 0x1279n, stopped: "SIGSEGV at 0x10", isBad: true, ended: false });
  expect(await go("run")).toMatchObject({ at: null, stopped: "SIGSEGV ended it", isBad: true, ended: true });
});

test("a program that never ends stops when the user says so", async () => {
  await start("wait");
  const running = go("run");
  await Bun.sleep(100);
  run!.interrupt();
  expect(await running).toMatchObject({ stopped: "it was stopped while it ran, in libc.so.6", isBad: false, ended: false });
});

test("a stop that the user asks for before the program runs is not lost", async () => {
  await start("start-interrupt");
  const going = goTo(0x125bn);
  run!.interrupt();
  expect(await going).toMatchObject({ at: open.image.entry, stopped: "it was stopped while it ran" });
});

test("a program that gander started ends with it, also while it runs", async () => {
  await start("wait-end");
  void run!.resume({ kind: "run" });
  await Bun.sleep(100);
  await run!.stop();
  run = null;
  expect((await readLog()).at(-1)).toBe("k");
});

test("a process that ran before goes on alone, without breakpoints", async () => {
  const at = address(0x1367n); // in the loop
  const view = await start("wait-attached", [at], "./program w > /dev/null & exec sudo gdbserver --attach - $!");
  expect(view).toMatchObject({ stopped: "it is paused, in libc.so.6", isBad: false });
  expect((await go("run")).at).toBe(at);
  await run!.stop();
  run = null;
  expect((await readLog()).slice(-2)).toEqual([expect.stringMatching(/^z0,\w+367,1$/), "D"]);
});

test("a process of another file, and a command that is not gdbserver, are problems", async () => {
  const other = await openProgram(join(PROGRAM, "../../core/program"));
  expect(await DebugSession.start(other, "other", serverCommand("start-other", log), [], noFiles)).toEqual({ problem: "the process is of another file" });
  expect(await DebugSession.start(open, PROGRAM, "echo no such machine >&2", [], noFiles)).toEqual({ problem: "there is no gdbserver there: no such machine" });
});

test("the calls go through a library, and a step in it works as in the program", async () => {
  const folder = join(PROGRAM, "../../core");
  const [path, library] = [join(folder, "program"), join(folder, "libwalk.so")];
  const afterCall = { path: library, address: address(0x1035n) };
  let files: FindFile = noFiles;
  const started = await DebugSession.start(await openProgram(path), path, serverCommand("library", log, "env -i gdbserver - ./fx/program"), [afterCall], (module) => files(module));
  if ("problem" in started) throw new Error(started.problem);
  run = started.run;
  const inVisit = { path, address: address(0x1040n) };
  await run.setBreakpoint(inVisit, true);
  const callsOf = (view: Pick<RunView, "calls">) => view.calls.map(({ at, where }) => `${where} ${at?.address.toString(16)}`);
  expect(callsOf(await go("run"))).toEqual(["sub_1040 1040", "libwalk.so undefined"]);
  files = async (module) => (module.path.endsWith("libwalk.so") ? library : null);
  const view = (await run.look(files))!; // the breakpoint in the library is there now
  expect(callsOf(view)).toEqual(["sub_1040 1040", "walk 1034", "sub_1080+0x73 10f3", "sub_1020+0x4 1024"]);
  expect((await run.resume({ kind: "run" })) as RunView).toMatchObject({ at: afterCall, calls: [{ where: "walk" }, {}, {}] });
  expect((await go("step")).at).toBe(address(0x1039n));
  await run.resume({ kind: "runTo", at: { path: library, address: address(0x1032n) } });
  await run.setBreakpoint(inVisit, false);
  expect(((await run.resume({ kind: "stepOver" })) as RunView).stopped).toBe("SIGSEGV at 0x10");
});
