import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { openScreen } from "../testScreen.tsx";

let screen: Awaited<ReturnType<typeof openScreen>>;
afterEach(async () => { await screen.close(); });

/** The title of the centre. */
const title = (text: string) => text.split("\n")[0]!.slice(33).trim();
const clear = "\x7f".repeat(40);

test("n renames the function on screen, or the one that the row calls, and ctrl+z goes back", async () => {
  screen = await openScreen("hello");
  await screen.until("7 functions");
  await screen.click("sub_1001690");
  await screen.until((text) => title(text).startsWith("sub_1001690"));
  await screen.type("n");
  await screen.until("Name of 0x1001690");
  await screen.typeAndEnter("quit_main"); // the letters are not keys
  await screen.until((text) => title(text).startsWith("quit_main") && text.split("quit_main").length > 2); // also in the list
  await screen.click("call     sub_1001700", "main");
  await screen.type("n");
  await screen.until("Name of 0x1001700");
  await screen.typeAndEnter("callee");
  await screen.until("call     callee");
  await screen.control("z");
  await screen.until("call     sub_1001700");
  await screen.control("z");
  await screen.until((text) => title(text).startsWith("sub_1001690") && text.includes("Undid: name of 0x1001690, quit_main"));
  await screen.control("y");
  await screen.until((text) => title(text).startsWith("quit_main"));
  expect(screen.quits()).toBe(0);
});

test("a name that cannot be used says why, and escape changes nothing", async () => {
  screen = await openScreen("values.so");
  await screen.until((text) => text.includes("2 functions") && title(text).startsWith("int twice"));
  await screen.type("n");
  await screen.until("Name of 0x15e0");
  await screen.typeAndEnter(`${clear}count`);
  await screen.until("0x15f0 already has the name count");
  await screen.escape();
  expect(title(await screen.text())).toStartWith("int twice");
  expect((await screen.edits()).history).toEqual([]);
});

test("; writes a comment at the selected row of code, a value and bytes, and : finds it", async () => {
  screen = await openScreen("values.so");
  await screen.until((text) => text.includes("2 functions") && title(text).startsWith("int twice"));
  await screen.type("j;");
  await screen.until("Comment at 0x15e1");
  await screen.typeAndEnter("sets the frame");
  expect((await screen.until("; sets the frame")).split("\n").find((line) => line.includes("; sets the frame"))).toContain("mov");

  await screen.type("g");
  await screen.typeAndEnter("chosen");
  await screen.until((text) => title(text).startsWith("3960"));
  await screen.type(";");
  await screen.typeAndEnter("a word");
  await screen.until("; a word");
  await screen.type("h");
  await screen.until((text) => title(text).startsWith("3960  .data") && text.includes("; a word"));

  await screen.type("g");
  await screen.type(":frame");
  await screen.until((text) => text.includes("sets the frame") && text.includes("15e1"));
  await screen.enter();
  await screen.until((text) => title(text).startsWith("int twice"));
  // The input starts with the old text, and without text the comment goes away.
  // The key does nothing until the row arrives, which the screen does not show.
  do await screen.type(";"); while (!(await screen.text()).includes("Comment at 0x15e1"));
  await screen.typeAndEnter(clear);
  await screen.until((text) => !text.includes("sets the frame"));
});

test("the screen shows what a command or an agent writes meanwhile", async () => {
  screen = await openScreen("values.so");
  await screen.until((text) => text.includes("2 functions") && title(text).startsWith("int twice"));
  (await screen.edits()).add({ by: "agent", reason: null, kind: "name", address: 0x15e0n as never, value: "by_agent" });
  await screen.until((text) => title(text).startsWith("int by_agent"));
});

test("v and ! mark the function, and / leaves only some in the list", async () => {
  const listed = (text: string) => text.split("\n").map((line) => line.slice(0, 32).trim());
  screen = await openScreen("records");
  await screen.until("16 functions");
  await screen.click("sub_1001a60");
  await screen.until((text) => title(text).startsWith("sub_1001a60"));
  await screen.type("!");
  await screen.until("Why sub_1001a60 is suspicious");
  await screen.typeAndEnter("count can be 8");
  await screen.until((text) => title(text).startsWith("sub_1001a60  suspicious: count can be 8") && listed(text).includes("!sub_1001a60"));
  await screen.click("sub_1001a20");
  await screen.until((text) => title(text).startsWith("sub_1001a20"));
  await screen.type("v");
  await screen.until((text) => listed(text).includes("+sub_1001a20"));

  await screen.type("/");
  const unmarked = listed(await screen.until((text) => text.includes("Functions: unmarked") && !listed(text).includes("+sub_1001a20")));
  expect(unmarked).not.toContain("!sub_1001a60");
  expect(unmarked).not.toContain("puts");
  await screen.click("sub_1001ad0");
  await screen.until((text) => title(text).startsWith("sub_1001ad0"));
  await screen.type("v");
  await screen.until((text) => !listed(text).some((name) => name.includes("sub_1001ad0"))); // it is read now
  await screen.type("/");
  await screen.until((text) => listed(text).filter((name) => name.includes("sub_")).join() === "!sub_1001a60");
  await screen.type("//v");
  await screen.until((text) => listed(text).includes("sub_1001ad0") && listed(text)[0]!.startsWith("Functions "));
});

// Without the compiler, there is nothing to test.
test.skipIf(!Bun.which("zig"))("y says in C what the function takes, and the other functions show it", async () => {
  screen = await openScreen("declared.so");
  await screen.until((text) => text.includes("functions") && text.includes("first"));
  await screen.click("first");
  await screen.until((text) => title(text).startsWith("long first(void *any)"));
  await screen.type("y");
  await screen.until("What first takes and returns, in C");
  await screen.typeAndEnter(`${clear}long first(foo_t *c)`);
  await screen.until("unknown type name 'foo_t'");
  await screen.typeAndEnter(`${clear}struct mine { int number; }; long first(struct mine *c)`);
  await screen.until((text) => title(text).startsWith("long first(mine *c)") && text.includes("c->number"));
  await screen.control("z"); // the function, and not the type that came with it
  await screen.until((text) => title(text).startsWith("long first(void *any)"));
}, 20_000);

test.skipIf(!Bun.which("zig"))("an action uses the types of a header", async () => {
  screen = await openScreen("device.so");
  await screen.until((text) => text.includes("functions") && text.includes("sub_14c0"));
  await screen.click("sub_14c0");
  await screen.until((text) => title(text).startsWith("sub_14c0"));
  await screen.control("o");
  await screen.typeAndEnter(">types and functions of a header");
  await screen.until("Header, such as");
  await screen.typeAndEnter(`device.h -I ${join(import.meta.dir, "../../../tests/fixtures/headers")}`);
  await screen.until("DEVICE_EVENTS");
  await screen.typeAndEnter(" -D DEVICE_EVENTS=int");
  await screen.until((text) => title(text).includes("device *, from device_open through run") && text.includes("device->speed"));
  await screen.type("n");
  await screen.until("Name of 0x14c0");
  await screen.typeAndEnter("device_show");
  await screen.until((text) => title(text).startsWith("int device_show(device *device)"));
}, 20_000);

test.skipIf(!Bun.which("zig"))("n names the member of a declared struct that the row uses", async () => {
  screen = await openScreen("device.so");
  await screen.until((text) => text.includes("functions") && text.includes("sub_14c0"));
  await screen.click("sub_14c0");
  await screen.until((text) => title(text).startsWith("sub_14c0"));
  await screen.type("y");
  await screen.until("takes and returns, in C");
  await screen.typeAndEnter("void show(struct device *device)");
  await screen.until("device+0x14");
  await screen.click("device+0x14");
  await screen.type("n");
  await screen.until("Member of device at 0x14, in C");
  await screen.typeAndEnter(""); // gander proposes a type with the size that the code uses
  await screen.until("device->field_14");
  await screen.click("device->field_14");
  await screen.type("n");
  await screen.until("Name of device->field_14");
  await screen.typeAndEnter(`${clear}speed`);
  await screen.until((text) => text.includes("device->speed") && text.includes("device->_0"));
}, 20_000);
