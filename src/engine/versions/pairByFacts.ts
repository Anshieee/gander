import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { CodeShape } from "./codeShape.ts";
import { factsOf } from "./facts.ts";
import type { Matches, Reason } from "./matchVersions.ts";

/** How much two functions must have in common, and how much of that the next best one can have. In 157 programs with other options, 96 of 100 pairs had the same name. */
const MIN_ALIKE = 0.25;
const MAX_SECOND = 0.7;
/** Two short functions with the same few facts are not surely the same. */
const FEW = 3;
/** What more functions than this have says nothing, and it takes long to compare them all. */
const MANY = 200;
/** A new pair helps to find those that it calls and those that call it. */
const ROUNDS = 6;

/**
 * Also pairs functions whose code is another one, because the compiler got other options: those that use the same things, call the
 * same functions and are called by the same ones. What few functions have counts more. As with `pairAlike`, it is good to show what
 * changed and not to move the names of the user.
 */
export function pairByFacts(old: OpenImage, next: OpenImage, matches: Matches): Matches {
  const functions = new Map(matches.functions);
  const back = new Map([...functions].map(([from, { to }]) => [to, from]));
  const [one, other] = [new Side(old, matches.old, functions), new Side(next, matches.next, back)];
  for (let round = 0; round < ROUNDS; round++) {
    const found = bestPairs(one.free((at) => at), other.free((at) => back.get(at))).filter(([from, to]) => !matches.isContradicted(from, to));
    if (found.length === 0) break;
    for (const [from, to] of found) {
      functions.set(from, { to, why: "facts" satisfies Reason });
      back.set(to, from);
    }
  }
  return { ...matches, functions };
}

/** The functions of one version. */
class Side {
  private readonly own = new Map<Address, ReadonlySet<string>>();
  private readonly uses = new Map<Address, ReadonlySet<Address>>();
  private readonly usedBy = new Map<Address, Set<Address>>();

  constructor(private readonly open: OpenImage, private readonly shapes: ReadonlyMap<Address, CodeShape>, private readonly paired: ReadonlyMap<Address, unknown>) {
    for (const [at, { references }] of shapes) {
      const used = new Set(references.map(({ to }) => open.functions.realStart(to)));
      this.uses.set(at, used);
      for (const to of used) if (shapes.has(to)) this.usedBy.set(to, (this.usedBy.get(to) ?? new Set()).add(at));
    }
  }

  /** The facts of each function without a pair. `inOld`: the address in the old version of a function that has one, so both sides call it the same. */
  free(inOld: (at: Address) => Address | undefined): Map<Address, ReadonlySet<string>> {
    const named = (kind: string, all: Iterable<Address>) => [...all].flatMap((at) => (this.paired.has(at) ? [`${kind} ${inOld(at)}`] : []));
    return new Map([...this.shapes].flatMap(([at, shape]) => {
      if (this.paired.has(at)) return [];
      if (!this.own.has(at)) this.own.set(at, factsOf(this.open, shape));
      return [[at, new Set([...this.own.get(at)!, ...named("calls", this.uses.get(at)!), ...named("called by", this.usedBy.get(at) ?? [])])] as const];
    }));
  }
}

interface Candidate { at: Address; alike: number }

/** Those where each one is by far the best for the other. */
function bestPairs(one: ReadonlyMap<Address, ReadonlySet<string>>, other: ReadonlyMap<Address, ReadonlySet<string>>): [Address, Address][] {
  const count = new Map<string, number>();
  const having = new Map<string, Address[]>();
  for (const facts of one.values()) for (const fact of facts) count.set(fact, (count.get(fact) ?? 0) + 1);
  for (const [at, facts] of other) for (const fact of facts) {
    count.set(fact, (count.get(fact) ?? 0) + 1);
    const known = having.get(fact);
    if (known) known.push(at);
    else having.set(fact, [at]);
  }
  const worth = new Map([...count].map(([fact, times]) => [fact, Math.log((one.size + other.size) / times)]));
  const sumOf = (facts: ReadonlySet<string>) => facts.values().reduce((sum, fact) => sum + worth.get(fact)!, 0);
  const sums = new Map([...other].map(([at, facts]) => [at, sumOf(facts)]));
  const [forOne, forOther] = [new Map<Address, Best>(), new Map<Address, Best>()];
  for (const [from, facts] of one) {
    const shared = new Map<Address, number>();
    for (const fact of facts) {
      const all = having.get(fact) ?? [];
      if (all.length <= MANY) for (const to of all) shared.set(to, (shared.get(to) ?? 0) + worth.get(fact)!);
    }
    const sum = sumOf(facts);
    for (const [to, both] of shared) {
      const alike = both / (sum + sums.get(to)! - both + FEW);
      offer(forOne, from, { at: to, alike });
      offer(forOther, to, { at: from, alike });
    }
  }
  return [...forOne].flatMap(([from, best]) => (isClear(best) && forOther.get(best.first.at)!.first.at === from && isClear(forOther.get(best.first.at)!) ? [[from, best.first.at] as [Address, Address]] : []));
}

/** `second`: how alike the next best one is. */
interface Best { first: Candidate; second: number }

function offer(found: Map<Address, Best>, at: Address, candidate: Candidate): void {
  const known = found.get(at);
  if (!known) found.set(at, { first: candidate, second: 0 });
  else if (candidate.alike > known.first.alike) found.set(at, { first: candidate, second: known.first.alike });
  else if (candidate.alike > known.second) known.second = candidate.alike;
}

const isClear = ({ first, second }: Best) => first.alike >= MIN_ALIKE && second <= first.alike * MAX_SECOND;
