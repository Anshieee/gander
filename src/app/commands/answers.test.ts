import { expect, test } from "bun:test";
import { answerItem } from "./answers.ts";

const textOf = (bytes: Uint8Array) => String(answerItem({ port: 80, file: "/tmp/ask.bin", bytes }));

test("an answer is a text or a hex dump, and rows that are the same are one line", () => {
  expect(textOf(Buffer.from("HTTP/1.0 200 OK\r\n\r\nhello\n"))).toBe("80, after ask.bin: 25 bytes\n    HTTP/1.0 200 OK\n    \n    hello");
  expect(textOf(new Uint8Array([0xd3, 0x41, ...Array(62).fill(0), 1]))).toBe(["80, after ask.bin: 65 bytes",
    `    0000  d3 41${" 00".repeat(14)}  .A..............`, `    0010  ${Array(16).fill("00").join(" ")}  ................`, "    (32 more bytes as in the row before)", `    0040  01${" ".repeat(45)}  .`].join("\n"));
  expect(textOf(Buffer.from(`a${"\u00e9".repeat(1000)}`)).split("\n").at(-1)).toBe("    (978 more bytes. --json has all)");
  expect(textOf(new Uint8Array(5000)).split("\n").slice(2)).toEqual(["    (1008 more bytes as in the row before)", "    (3976 more bytes. --json has all)"]);
});
