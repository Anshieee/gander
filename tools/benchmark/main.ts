#!/usr/bin/env bun
/** Measures how agents solve reversing exercises with gander and with the usual tools. See README.md. */
import { CASES } from "./cases.ts";
import { grade, readRows } from "./grade.ts";
import { report } from "./report.ts";
import { prepare } from "./trial.ts";

const [command, root, ...rest] = process.argv.slice(2);

if (command === "prepare" && root && rest.length >= 2) {
  const [name = "", attempt = "", only] = rest;
  for (const tools of (["gander", "usual"] as const).filter((one) => !only || one === only)) console.log(await prepare(root, { case: name, tools, attempt: Number(attempt) }));
} else if (command === "grade" && root && rest.length === 2) {
  const [id = "", transcript = ""] = rest;
  console.log(JSON.stringify(await grade(root, id, transcript), null, 1));
} else if (command === "report") {
  const names = [root, ...rest].filter(Boolean);
  const cases = CASES.filter((one) => names.length === 0 || names.includes(one.name));
  console.log(report(readRows().filter((row) => cases.some((one) => one.name === row.case)), cases));
} else {
  console.error("usage: main.ts prepare <folder> <case> <attempt> [gander|usual] | main.ts grade <folder> <trial> <transcript> | main.ts report [<case>...]");
  process.exitCode = 2;
}
