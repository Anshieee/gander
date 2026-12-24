import { expect, test } from "bun:test";
import { findLayerProblems } from "./layers.ts";
import { readSourceFiles } from "./sourceFiles.ts";

test("imports in src/ follow the layers in AGENTS.md", async () => {
  expect(findLayerProblems(await readSourceFiles("src/**/*.{ts,tsx}"))).toEqual([]);
});

test("the check accepts allowed imports and reports the others", () => {
  const problems = findLayerProblems([
    { path: "src/engine/open.ts", text: 'import { load } from "../loaders/index.ts"; import "./types.ts"; import "react";' },
    { path: "src/engine/draw.ts", text: 'import { App } from "../tui/App.tsx";' },
    { path: "src/loaders/elf/index.ts", text: 'export * from "../../decoder/index.ts";' },
    { path: "src/shared/late.ts", text: 'await import("../engine/open.ts");' },
    { path: "src/tui/try.ts", text: 'import { Engine } from "../../spikes/evaluator/engine.ts";' },
    { path: "src/types.ts", text: "" },
  ]);
  expect(problems).toEqual([
    "src/engine/draw.ts imports src/tui/App.tsx",
    "src/loaders/elf/index.ts imports src/decoder/index.ts",
    "src/shared/late.ts imports src/engine/open.ts",
    "src/tui/try.ts imports spikes/evaluator/engine.ts",
    "src/types.ts is not in the folder of a layer",
  ]);
});
