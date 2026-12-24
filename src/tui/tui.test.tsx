import { afterEach, expect, test } from "bun:test";
import { openScreen } from "./testScreen.tsx";

let screen: Awaited<ReturnType<typeof openScreen>>;
afterEach(async () => { await screen.close(); });

/** The title of the listing, which names the function on screen. */
const title = (text: string) => text.split("\n")[0]!.slice(33).trim();

test("a file opens at its entry point, with the functions at the left", async () => {
  screen = await openScreen("hello");
  const text = await screen.until("7 functions");
  expect(title(text)).toStartWith("sub_1001660");
  expect(text).toContain("fprintf");
});

test("the omnibox goes to a function by its name or address, and escape goes back", async () => {
  screen = await openScreen("shapes.so");
  await screen.until((text) => title(text).includes("Square::area"));
  await screen.type("g");
  await screen.type("tot");
  await screen.until("1370");
  await screen.enter();
  await screen.until((text) => title(text).includes("total"));
  await screen.escape();
  await screen.until((text) => title(text).includes("Square::area"));
  // Enter right after the text must use the results of that text.
  await screen.type("g");
  await screen.typeAndEnter("0x1371");
  await screen.until((text) => title(text).includes("total"));
});

test("a click follows a reference in the listing, and a function in the list", async () => {
  screen = await openScreen("hello");
  await screen.until("7 functions");
  await screen.click("sub_1001690");
  await screen.until((text) => title(text).startsWith("sub_1001690"));
  await screen.click("sub_1001700", "listing");
  await screen.until((text) => title(text).startsWith("sub_1001700"));
  await screen.escape();
  await screen.until((text) => title(text).startsWith("sub_1001690"));
  await screen.type("f");
  await screen.until((text) => title(text).startsWith("sub_1001700"));
});

test("a file that gander cannot read shows the reason", async () => {
  screen = await openScreen("hello.c");
  await screen.until("the file format is not known");
});

test("the omnibox finds actions after >", async () => {
  screen = await openScreen("hello");
  await screen.until("7 functions");
  await screen.type("g");
  await screen.type(">quit");
  await screen.until("ctrl+c");
  await screen.enter();
  await screen.until(() => screen.quits() === 1);
});
