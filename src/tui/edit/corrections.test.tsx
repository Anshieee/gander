import { afterEach, expect, test } from "bun:test";
import { openScreen } from "../testScreen.tsx";

let screen: Awaited<ReturnType<typeof openScreen>>;
afterEach(async () => { await screen.close(); });

const title = (text: string) => text.split("\n")[0]!.slice(33).trim();
const choose = async (action: string) => {
  await screen.type("g");
  await screen.typeAndEnter(`>${action}`);
};

test("a corrected function changes its callers, says who did it, and ctrl+z takes it back", async () => {
  screen = await openScreen("crash", { width: 140, height: 40 });
  await screen.until("27 functions");
  await screen.click(/\bput\b/);
  await screen.until((text) => title(text).includes("put("));
  expect(title(await screen.text())).not.toContain("never returns");
  await choose("Correct: the function never returns");
  await screen.until((text) => title(text).includes("never returns (you)") && /functions? changed/.test(text));
  expect((await screen.edits()).corrected).toMatchObject([{ kind: "returns", value: "never", by: "user" }]);
  await screen.control("z");
  await screen.until((text) => !title(text).includes("never returns") && /functions? changed/.test(text));
});

test("a function that starts in the middle of another one is on the screen, and goes back into it", async () => {
  screen = await openScreen("values.so");
  await screen.until((text) => text.includes("2 functions") && title(text).startsWith("int twice"));
  await screen.type("j");
  await choose("Correct: a function starts");
  await screen.until((text) => title(text).startsWith("sub_15e1") && title(text).includes("a function starts here (you)") && text.includes("3 functions"));
  await choose("Correct: a function starts");
  await screen.until((text) => title(text).startsWith("int twice") && text.includes("2 functions"));
});

test("a correction that a command writes also changes the open screen", async () => {
  screen = await openScreen("values.so");
  await screen.until((text) => text.includes("2 functions") && title(text).startsWith("int twice"));
  const edits = await screen.edits();
  edits.add({ kind: "start", address: 0x15e0n as never, value: "no", by: "agent", reason: "a test" });
  await screen.until((text) => text.includes("1 functions") || text.includes("1 function "));
  expect(await screen.text()).toContain("1 gone: twice");
});

test("only a jump that the program computes can have targets", async () => {
  screen = await openScreen("values.so");
  await screen.until((text) => text.includes("2 functions") && title(text).startsWith("int twice"));
  await choose("Correct: where the selected jump");
  await screen.until("The selected row is not a jump that the program computes");
  await choose("Correct: the selected call");
  await screen.until("The selected row is not a call");
});
