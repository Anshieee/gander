/** Checks the answer of a trial on Linux, and keeps one row about it. */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";

import { findCase } from "./cases.ts";
import { readWork, type Work } from "./transcript.ts";
import { readTrials, type Trial } from "./trial.ts";

export interface Row extends Trial, Work {
  readonly date: string;
  readonly gander: string;
  readonly solved: boolean;
  readonly why: string;
  /** Commands of gander, or of Linux and Ghidra. */
  readonly commands: number;
  readonly failed: number;
  /** What the agent said that it knew before: nothing, the original source of the program, the exercise, or also its flag. Written by hand. */
  readonly remembered?: "nothing" | "source" | "exercise" | "flag";
  /** Written by a person who read the trial, for those that failed. */
  readonly cause?: string;
}

export const RESULTS = join(import.meta.dir, "results.jsonl");
export const readRows = (): Row[] => (existsSync(RESULTS) ? readFileSync(RESULTS, "utf8").trimEnd().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);

export async function grade(root: string, id: string, transcript: string): Promise<Row> {
  const trial = readTrials(root).find((one) => one.id === id);
  if (!trial) throw new Error(`no trial ${id}`);
  const one = findCase(trial.case);
  const folder = join(root, trial.tools, id);
  const vm = ["-F", process.env.VM_CONFIG ?? "", "gander-local"];
  await $`COPYFILE_DISABLE=1 tar --no-xattrs -cf - -C ${folder} . | ssh ${vm} ${`rm -rf bench/graded/${id} && mkdir -p bench/graded/${id} && tar xf - -C bench/graded/${id}`}`.quiet();
  const said = await $`ssh ${vm} ${`cd bench && python3 cases/check.py ${one.built ?? "flag"} graded/${id} out ${one.flag ?? ""}`}`.json();
  const work = readWork(transcript, trial.tools, folder);
  // Without what a person tried in the folder before or after.
  const isDuring = (at: number) => at >= work.started && at <= work.started + work.seconds + 1;
  const mine = readFileSync(join(root, "state/commands.tsv"), "utf8").trimEnd().split("\n").map((line) => line.split("\t")).filter((line) => line[1] === id && isDuring(Number(line[0])));
  const row: Row = {
    ...trial,
    date: new Date().toISOString().slice(0, 10),
    gander: (await $`git -C ${import.meta.dir} log -1 --format=%h -- ../../src`.text()).trim(),
    ...said,
    ...work,
    commands: mine.filter(([, , kind]) => kind !== "failed").length,
    failed: mine.filter(([, , kind]) => kind === "failed").length,
  };
  appendFileSync(RESULTS, `${JSON.stringify(row)}\n`);
  return row;
}
