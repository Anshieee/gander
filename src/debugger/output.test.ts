import { expect, test } from "bun:test";
import { Output } from "./output.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a short output is complete, also when a letter comes in two pieces", () => {
  const output = new Output();
  for (const piece of [bytes("señal").subarray(0, 3), bytes("señal").subarray(3), bytes("x".repeat(4091))]) output.add(piece);
  expect({ ...output }).toMatchObject({ text: `señal${"x".repeat(4091)}`, cutFrom: null });
});

test("a long output keeps its end and says how many bytes there were, until it starts again", () => {
  const output = new Output();
  for (const piece of ["a".repeat(4096), "ñ", "end"]) output.add(bytes(piece));
  expect({ ...output }).toMatchObject({ text: `${"a".repeat(4092)}ñend`, cutFrom: 4101 });
  output.startAgain();
  output.add(bytes("hello"));
  expect({ ...output }).toMatchObject({ text: "hello", cutFrom: null });
});
