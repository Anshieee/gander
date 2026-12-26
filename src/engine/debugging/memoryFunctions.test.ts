import { expect, test } from "bun:test";
import { MEMORY_FUNCTIONS } from "./memoryFunctions.ts";

test("the wide functions have letters of 4 bytes", () => {
  expect(MEMORY_FUNCTIONS.get("strlen")).toEqual({ kind: "text", width: 1 });
  expect(MEMORY_FUNCTIONS.get("wcslen")).toEqual({ kind: "text", width: 4 });
});
