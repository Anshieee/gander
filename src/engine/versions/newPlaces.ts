import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { alignCode } from "./alignCode.ts";
import { Alike } from "./alike.ts";
import type { CodeShape } from "./codeShape.ts";
import type { Matches } from "./matchVersions.ts";

/** Where something of the old version is in the next one. */
export type NewPlace =
  /** `isEqual`: the code of its function is the same. Data has no code. */
  | { kind: "sure"; at: Address; isEqual: boolean }
  /** The best candidates first. There can be none. */
  | { kind: "doubtful"; why: string; candidates: readonly Address[] };

const MAX_CANDIDATES = 3;
/** How much a candidate must have in common. */
const MIN_ALIKE = 0.25;
/** An instruction is only surely the same when so many before and after it are too. In real programs, 1 of 2,000 was wrong with 2, and many more with less. */
const SIDE = 2;

/** Says where the things of an old version are. */
export class NewPlaces {
  /** The functions of the next version that are not surely another one. */
  private readonly free: readonly (readonly [Address, CodeShape])[];
  private readonly alike: Alike;

  constructor(private readonly old: OpenImage, private readonly next: OpenImage, private readonly matches: Matches) {
    const taken = new Set([...matches.functions.values()].map(({ to }) => to));
    this.free = [...matches.next].filter(([at]) => !taken.has(at));
    this.alike = new Alike(this.free);
  }

  of(at: Address): NewPlace {
    const { functions, data, maybe } = this.matches;
    const start = this.old.functions.startOf(at);
    const shape = start === null ? undefined : this.matches.old.get(start);
    if (start === null || !shape) {
      const to = data.get(at);
      if (to !== undefined) return { kind: "sure", at: to, isEqual: false };
      const candidates = maybe.get(at) ?? [];
      return doubtful(candidates.length > 0 ? "the code uses several things in its place" : "no code that is the same uses it", candidates);
    }
    const found = functions.get(start);
    if (!found) return this.similar(start, shape);
    const other = this.matches.next.get(found.to)!;
    const isEqual = shape.key === other.key;
    return at === start ? { kind: "sure", at: found.to, isEqual } : this.inside(at, shape, other, found.to, isEqual);
  }

  private inside(at: Address, one: CodeShape, other: CodeShape, start: Address, isEqual: boolean): NewPlace {
    const places = alignCode(one, other);
    const index = one.positions.indexOf(this.old.code.positionOf(at)!);
    const addressOf = (place: number) => this.next.code.addressOf(other.positions[place]!);
    if (index < 0) return doubtful("it is not at an instruction", [start]);
    const place = places[index]!;
    if (place >= 0 && isSure(places, index, other.positions.length)) return { kind: "sure", at: addressOf(place), isEqual };
    const before = places.subarray(0, index + 1).findLast((each) => each >= 0);
    return doubtful("the code around it changed", [before === undefined ? start : addressOf(before)]);
  }

  private similar(start: Address, shape: CodeShape): NewPlace {
    const equal = this.free.filter(([, { key }]) => key === shape.key).map(([at]) => at);
    const used = (this.matches.maybe.get(start) ?? []).filter((at) => this.free.some(([other]) => other === at));
    if (equal.length > 0) return doubtful(`${equal.length === 1 ? "another function had" : `${equal.length} functions have`} the same code`, [...used.filter((at) => equal.includes(at)), ...equal]);
    const alike = [...this.alike.to(shape)].filter(([, part]) => part >= MIN_ALIKE).sort((a, b) => b[1] - a[1]).map(([at]) => at);
    const candidates = [...used, ...alike];
    return doubtful(candidates.length > 0 ? "its code changed" : "no function is like it", candidates);
  }
}

const doubtful = (why: string, candidates: readonly Address[]): NewPlace => ({ kind: "doubtful", why, candidates: [...new Set(candidates)].slice(0, MAX_CANDIDATES) });

/** The start and the end of the function are as good as instructions that are the same. */
function isSure(places: Int32Array, index: number, size: number): boolean {
  const place = places[index]!;
  const isSame = (step: number) => {
    const [i, j] = [index + step, place + step];
    const isOutside = i < 0 || i >= places.length;
    return isOutside ? j < 0 || j >= size : places[i] === j;
  };
  for (let step = 1; step <= SIDE; step++) if (!isSame(step) || !isSame(-step)) return false;
  return true;
}
