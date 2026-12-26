import { basename } from "node:path";
import type { Module } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CrashStack } from "../crash/findCrash.ts";
import type { OpenImage } from "../openImage.ts";
import { type Step, throughText } from "../routes/callers.ts";
import type { Routes } from "../routes/findRoutes.ts";
import type { Location } from "../project/linkScope.ts";
import { shortPath } from "../project/pathFrom.ts";
import type { FileUses } from "../project/projectUses.ts";
import { codePlaceText, describeUse, entryText, placeText } from "../uses/describeUse.ts";
import type { Use } from "../uses/findUses.ts";

/** Calls that the screen shows one under the other. */
export interface StackView {
  title: string;
  /** The thing that its frames use, in the file that has them. null: they are calls of the file that gave them. */
  used: Location | null;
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
    title, used: null, frames: frames.map(({ index, at, name, module }) => ({ index, at, module: at === null ? module : null, where: at === null ? name ?? (module && basename(module.path)) : codePlaceText(open, at) })),
  }));

const noteOf = (step: Step) => {
  const note = step.isAddress ? "takes the address" : throughText(step);
  return note && ` (${note})`;
};

/** Each route goes down two times from the function that reaches both: to the source, and to the target. */
export function routeViews(open: OpenImage, target: Address, { routes }: Routes): StackView[] {
  const { names } = open;
  const goDown = (steps: readonly Step[], end: { at: Address | null; where: string }) =>
    [...steps.map((step) => ({ at: step.at, where: `${codePlaceText(open, step.at)}${noteOf(step)}` })), end].map((frame, index) => ({ index, module: null, ...frame }));
  const last = { at: target, where: names.ofFunction(target) };
  return routes.flatMap(({ from, meeting, toSource, toTarget }) => {
    const start = names.ofFunction(meeting);
    if (from.kind === "outside") return [{ title: `Other code can call ${start}`, used: null, frames: goDown(toTarget, last) }];
    return [
      { title: `${from.name}, called from ${start}`, used: null, frames: goDown(toSource, { at: null, where: from.name }) },
      { title: `and ${start} gets here`, used: null, frames: goDown(toTarget, last) },
    ];
  });
}

/** The uses of one thing in a file of a project. */
export function useView({ path, image, at, target, uses }: FileUses, folder: string): StackView {
  const doubt = target.kind === "linked" ? "" : ", where it can be another one, because gander does not know its library";
  return {
    title: `${shortPath(folder, path)}${doubt}`,
    used: { path, address: at }, frames: useFrames(image, uses),
  };
}

export const useFrames = (image: OpenImage, uses: readonly Use[]): StackView["frames"] =>
  uses.map((use, i) => {
    const { how, entry, ...place } = describeUse(image, use);
    return { index: i + 1, at: use.from, module: null, where: `${how} ${placeText(place)}${entry ? ` ${entryText(image, entry)}` : ""}` };
  });
