import { basename } from "node:path";
import type { Module } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CrashStack } from "../crash/findCrash.ts";
import type { OpenImage } from "../openImage.ts";
import type { Step } from "../routes/callers.ts";
import type { Routes } from "../routes/findRoutes.ts";
import { codePlaceText } from "../uses/describeUse.ts";

/** Calls that the screen shows one under the other. */
export interface StackView {
  title: string;
  frames: readonly {
    index: number;
    /** null: it is in another file. */
    at: Address | null;
    /** The file that has the code, when it is another one and the log says it. */
    module: Module | null;
    /** null: nothing says it. */
    where: string | null;
  }[];
}

/** The functions have their names in gander, and those of other files the ones of the log. */
export const crashViews = (open: OpenImage, stacks: readonly CrashStack[]): StackView[] =>
  stacks.map(({ title, frames }) => ({
    title, frames: frames.map(({ index, at, name, module }) => ({ index, at, module: at === null ? module : null, where: at === null ? name ?? (module && basename(module.path)) : codePlaceText(open, at) })),
  }));

/** Each route goes down two times from the function that reaches both: to the source, and to the target. */
export function routeViews(open: OpenImage, target: Address, { routes }: Routes): StackView[] {
  const { names } = open;
  const goDown = (steps: readonly Step[], end: { at: Address | null; where: string }) =>
    [...steps.map(({ at, isAddress }) => ({ at, where: `${codePlaceText(open, at)}${isAddress ? " (takes the address)" : ""}` })), end].map((frame, index) => ({ index, module: null, ...frame }));
  const last = { at: target, where: names.ofFunction(target) };
  return routes.flatMap(({ from, meeting, toSource, toTarget }) => {
    const start = names.ofFunction(meeting);
    if (from.kind === "outside") return [{ title: `Other code can call ${start}`, frames: goDown(toTarget, last) }];
    return [
      { title: `${from.name}, called from ${start}`, frames: goDown(toSource, { at: null, where: from.name }) },
      { title: `and ${start} gets here`, frames: goDown(toTarget, last) },
    ];
  });
}
