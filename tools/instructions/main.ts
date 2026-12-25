#!/usr/bin/env bun
/** Compares what the emulator does with each instruction with what a real processor does. See README.md. */
import { readFileSync, writeFileSync } from "node:fs";

import { type Case, CODE_SIZE, LIST, makeCase, makeData, readList, RUNS } from "./cases.ts";
import { emulate } from "./emulate.ts";

const [command, file] = process.argv.slice(2);
const list = readList();
const cases = list.flatMap((listed) => Array.from({ length: RUNS }, (_, run) => makeCase(listed, run)));

if (command === "write" && file) {
  writeFileSync(file, Buffer.concat([makeData(), ...cases.map(packed)]));
} else if (command === "compare" && file) {
  const real = readFileSync(file, "utf8").trimEnd().split("\n");
  if (real.length !== cases.length) throw new Error(`${file} has ${real.length} results for ${cases.length} cases`);
  const emulated = await emulate(cases);
  const isSame = (line: number) => Array.from({ length: RUNS }, (_, run) => line * RUNS + run).every((i) => emulated[i] === real[i]);
  for (const [line, { text }] of list.entries()) {
    if (!isSame(line)) console.log(`${text}\t${real.slice(line * RUNS, (line + 1) * RUNS)}\t${emulated.slice(line * RUNS, (line + 1) * RUNS)}`);
  }
  const lines = list.map(({ bytes, base, text }, line) => [Buffer.from(bytes).toString("hex"), base, real.slice(line * RUNS, (line + 1) * RUNS).join(" "), text].join("\t"));
  writeFileSync(LIST, `${lines.join("\n")}\n`);
} else {
  console.error("usage: main.ts write <cases.bin> | main.ts compare <results.txt>");
  process.exitCode = 2;
}

function packed({ code, registers, flags, vectors }: Case): Uint8Array {
  const start = Buffer.alloc(CODE_SIZE + 8 + 128 + 8);
  start.set(code);
  [BigInt(code.length), ...registers, flags].forEach((value, i) => start.writeBigUInt64LE(value, CODE_SIZE + 8 * i));
  return Buffer.concat([start, vectors]);
}
