import type { Address } from "../../shared/index.ts";
import { isSameRecord } from "../inference/evidence.ts";
import { nameOfType } from "../inference/typed.ts";
import { nameOfRegister } from "../inference/variables.ts";
import type { OpenImage } from "../openImage.ts";

/** What a function gets from the declarations of others. */
export interface IncomingText {
  /** `rdi`, or `result`. */
  place: string;
  /** Such as `conn *, from parse`, or `Shape *, from its name` for a function of C++. */
  text: string;
  /** The others disagree, so gander uses none of the types. */
  isDisagreement: boolean;
}

export function describeIncoming({ declarations: { spread }, names }: OpenImage, start: Address): IncomingText[] {
  return (spread?.incoming(start) ?? []).map(({ register, decision }) => {
    const texts = (decision.kind === "decided" ? [decision.value] : decision.against.filter(({ target }, i, all) => all.findIndex((other) => isSameRecord(other.target, target)) === i))
      .map(({ target, origin: { at }, through }) => `${nameOfType(target)} *, from ${at === start ? "its name" : names.ofFunction(at)}${through === at ? "" : ` through ${names.ofFunction(through)}`}`);
    return { place: register === null ? "result" : nameOfRegister(register), text: texts.join(" or "), isDisagreement: decision.kind === "conflict" };
  });
}
