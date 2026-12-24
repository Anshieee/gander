import { join } from "node:path";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { startEngine } from "../engine/index.ts";
import { App } from "./App.tsx";
import { Workspace } from "./model/workspace.ts";
import { FUNCTIONS_WIDTH } from "./view/FunctionList.tsx";

/** Opens a fixture on a screen for tests, with the real engine in its thread. */
export async function openScreen(fixture: string, size = { width: 110, height: 20 }) {
  let quits = 0;
  const path = join(import.meta.dir, "../../tests/fixtures/elf", fixture);
  const workspace = new Workspace((onEvent) => startEngine(path, onEvent, (message) => { throw new Error(message); }), () => quits++);
  const test = await testRender(<App workspace={workspace} name={fixture} />, { ...size, exitOnCtrlC: false });

  const text = async () => {
    await act(async () => { await test.renderOnce(); });
    return test.captureCharFrame();
  };
  /** Waits until the screen shows something, and gives the screen. */
  const until = async (shows: string | ((screen: string) => boolean)) => {
    const check = typeof shows === "string" ? (screen: string) => screen.includes(shows) : shows;
    for (let i = 0; i < 200; i++) {
      const screen = await text();
      if (check(screen)) return screen;
      await act(async () => { await Bun.sleep(10); });
    }
    throw new Error(`the screen never showed ${shows}:\n${await text()}`);
  };
  /** Waits for a text in one of the panels, and clicks on it. */
  const click = async (label: string, place: "functions" | "listing" = "functions") => {
    const find = (line: string) => (place === "functions" ? line.indexOf(label) : line.indexOf(label, FUNCTIONS_WIDTH));
    const lines = (await until((screen) => screen.split("\n").some((line) => find(line) >= 0))).split("\n");
    const y = lines.findIndex((line) => find(line) >= 0);
    await act(async () => { await test.mockMouse.click(find(lines[y]!), y); });
  };
  /** The texts on screen with a background color. */
  const withBackground = async (color: string) => {
    await text();
    const wanted = RGBA.fromHex(color);
    return test.captureSpans().lines.flatMap(({ spans }) => spans.filter(({ bg }) => bg.equals(wanted)).map((span) => span.text));
  };
  return {
    text, until, click, withBackground,
    quits: () => quits,
    /** A key such as "g", or text to type. */
    type: (keys: string) => act(async () => { await test.mockInput.typeText(keys); }),
    /** Presses Enter before the screen can answer to the text. */
    typeAndEnter: (keys: string) => act(async () => { await test.mockInput.typeText(keys); test.mockInput.pressEnter(); }),
    enter: () => act(async () => { test.mockInput.pressEnter(); }),
    /** A lone escape byte can start a longer key, so the terminal waits before it reports it. */
    escape: () => act(async () => { test.mockInput.pressEscape(); await Bun.sleep(50); }),
    close: () => act(async () => { workspace.engine.stop(); test.renderer.destroy(); }),
  };
}
