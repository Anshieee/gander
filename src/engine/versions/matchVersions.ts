import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { alignCode } from "./alignCode.ts";
import { Alike } from "./alike.ts";
import { type CodeShape, shapeOf } from "./codeShape.ts";

/** A caller can start to use another function at the same place, so the two must have at least this in common. */
const MIN_ALIKE = 0.1;

/** Why something is the same in both: somebody gave it the same name, the files do, only these two have that code, the same code uses it, or it is the same function of a library that gander knows. "alike" is only from `pairAlike`, and "facts" from `pairByFacts`. */
export type Reason = "name" | "symbol" | "code" | "reference" | "library" | "alike" | "facts";

/** What is the same in two versions of a file. */
export interface Matches {
  /** The functions that are the same, by the start of the old one. */
  functions: ReadonlyMap<Address, { to: Address; why: Reason }>;
  /** The same for data. */
  data: ReadonlyMap<Address, Address>;
  /** What the new code uses where the old one used something, when it is not sure. */
  maybe: ReadonlyMap<Address, readonly Address[]>;
  /** Other code says at least as many times that one of the two is something else. */
  isContradicted: (from: Address, to: Address) => boolean;
  old: ReadonlyMap<Address, CodeShape>;
  next: ReadonlyMap<Address, CodeShape>;
}

/** Programs that have nothing to do with each other have some equal functions that are shorter, such as `mov eax, edi; ret`. */
const MIN_CODE = 8;
/** When the two also use the same things, less code is enough. */
const MIN_WITH_USES = 4;

/** Finds the functions and the data of a version in the next one. A wrong pair is worse than none. */
export function matchVersions(old: OpenImage, next: OpenImage): Matches {
  const [oldShapes, nextShapes] = [shapesOf(old), shapesOf(next)];
  const functions = new Map<Address, { to: Address; why: Reason }>();
  const data = new Map<Address, Address>();
  const taken = new Set<Address>();
  let waiting: [Address, Address][] = [];
  const pair = (from: Address, to: Address, why: Reason) => {
    if (functions.has(from) || taken.has(to)) return;
    functions.set(from, { to, why });
    taken.add(to);
    waiting.push([from, to]);
  };
  for (const [from, to] of sameKeys(givenIn(old), givenIn(next))) if (oldShapes.has(from) && nextShapes.has(to)) pair(from, to, "name");
  for (const [from, to] of sameKeys(symbolsOf(old, "function"), symbolsOf(next, "function"))) if (oldShapes.has(from) && nextShapes.has(to)) pair(from, to, "symbol");
  for (const [from, to] of sameKeys(keysOf(oldShapes), keysOf(nextShapes))) pair(from, to, "code");

  const oldFree = new Alike([...oldShapes].filter(([at]) => !functions.has(at)));
  const nextFree = new Alike([...nextShapes].filter(([at]) => !taken.has(at)));
  /** When a function is gone, its callers can use one like it, which was there before too. */
  const areBest = (from: Address, to: Address) => {
    const [before, after] = [oldFree.to(nextShapes.get(to)!), nextFree.to(oldShapes.get(from)!)];
    const alike = after.get(to) ?? 0;
    return alike >= MIN_ALIKE && ![...before].some(([at, part]) => part > alike && !functions.has(at)) && ![...after].some(([at, part]) => part > alike && !taken.has(at));
  };
  const uses = new Votes();
  const usedBy = new Votes();
  /** Pairs what the code of the new pairs uses. */
  const follow = () => {
    while (waiting.length > 0) {
      const pairs = waiting;
      waiting = [];
      for (const [from, to] of pairs) {
        const [one, other] = [oldShapes.get(from)!, nextShapes.get(to)!];
        const places = alignCode(one, other);
        const used = new Map(other.references.map((reference) => [reference.index, reference.to]));
        for (const reference of one.references) {
          const now = used.get(places[reference.index]!);
          if (now === undefined) continue;
          const [before, after] = [old.functions.realStart(reference.to), next.functions.realStart(now)];
          uses.add(before, after);
          usedBy.add(after, before);
        }
      }
      for (const [from, to] of uses.agreed(usedBy)) {
        if (oldShapes.has(from) && nextShapes.has(to) && !functions.has(from) && !taken.has(to) && areBest(from, to)) pair(from, to, "reference");
      }
    }
  };
  follow();
  for (const [from, to] of sameKeys(knownIn(old), knownIn(next))) if (oldShapes.has(from) && nextShapes.has(to) && !functions.has(from) && !taken.has(to) && areBest(from, to)) pair(from, to, "library");
  follow();
  /** Functions with the same code that use different things, such as two that give one variable each, are the same when what they use is. */
  const pairByUses = () => {
    const same = [...uses.agreed(usedBy)];
    const [before, after] = [keysWithUses(old, oldShapes, new Map(same.map(([from]) => [from, from]))), keysWithUses(next, nextShapes, new Map(same.map(([from, to]) => [to, from])))];
    for (const [from, to] of sameKeys(before, after)) pair(from, to, "code");
    return waiting.length > 0;
  };
  while (pairByUses()) follow();
  const agreed = new Map(uses.agreed(usedBy));
  for (const [from, { to, why }] of functions) if (why === "reference" && agreed.get(from) !== to) functions.delete(from); // a later use said something else
  for (const [from, to] of agreed) if (!old.functions.has(from) && !next.functions.has(to)) data.set(from, to);
  for (const [from, to] of sameKeys(symbolsOf(old, "data"), symbolsOf(next, "data"))) data.set(from, to);
  for (const [from, to] of sameKeys(givenIn(old), givenIn(next))) if (!old.functions.has(from) && !next.functions.has(to)) data.set(from, to);
  return { functions, data, maybe: uses.all, isContradicted: (from, to) => uses.hasOther(from, to) || usedBy.hasOther(to, from), old: oldShapes, next: nextShapes };
}

/** What the other version uses at the same places. */
class Votes {
  private readonly found = new Map<Address, Map<Address, number>>();

  add(from: Address, to: Address): void {
    const found = this.found.get(from) ?? new Map<Address, number>();
    this.found.set(from, found.set(to, (found.get(to) ?? 0) + 1));
  }

  hasOther(from: Address, to: Address): boolean {
    const found = this.found.get(from);
    return found !== undefined && [...found].some(([at, count]) => at !== to && count >= (found.get(to) ?? 0));
  }

  /** The pairs where all the places say the same, in both directions. */
  *agreed(back: Votes): Generator<[Address, Address]> {
    for (const [from, found] of this.found) {
      const [to] = found.keys();
      if (found.size === 1 && back.found.get(to!)!.size === 1) yield [from, to!];
    }
  }

  get all(): ReadonlyMap<Address, readonly Address[]> {
    return new Map([...this.found].map(([from, found]) => [from, [...found.keys()]]));
  }
}

const shapesOf = (open: OpenImage) => new Map([...open.functions].flatMap((entry) => (entry.kind === "code" ? [[entry.address, shapeOf(open, entry)] as const] : [])));

/** Something with a key that several have. null: it does not say which one. */
type Unique = Map<string, Address | null>;

function addTo(found: Unique, key: string, at: Address): void {
  found.set(key, (found.get(key) ?? (found.has(key) ? null : at)) === at ? at : null);
}

function* sameKeys(one: Unique, other: Unique): Generator<[Address, Address]> {
  for (const [key, from] of one) {
    const to = other.get(key) ?? null;
    if (from !== null && to !== null) yield [from, to];
  }
}

function keysOf(shapes: ReadonlyMap<Address, CodeShape>): Unique {
  const found: Unique = new Map();
  for (const [at, { key, positions }] of shapes) if (positions.length >= MIN_CODE) addTo(found, key, at);
  return found;
}

/** The code of each function together with what it uses. `inOld`: the addresses in the old version. Without one of these, it does not say which function it is. */
function keysWithUses(open: OpenImage, shapes: ReadonlyMap<Address, CodeShape>, inOld: ReadonlyMap<Address, Address>): Unique {
  const found: Unique = new Map();
  for (const [at, { key, positions, references }] of shapes) {
    const used = references.map(({ to }) => inOld.get(open.functions.realStart(to)));
    if (positions.length >= MIN_WITH_USES && used.length > 0 && !used.includes(undefined)) addTo(found, `${key} ${used.join(" ")}`, at);
  }
  return found;
}

/** The names of the user and of agents. */
const givenIn = ({ edits }: OpenImage): Unique => new Map([...edits.names].map(([at, { value }]) => [value!, at]));

function knownIn({ known }: OpenImage): Unique {
  const found: Unique = new Map();
  for (const [at, { name, kind }] of known.all) if (kind === "code") addTo(found, name, at);
  return found;
}

function symbolsOf({ image }: OpenImage, wanted: "function" | "data"): Unique {
  const found: Unique = new Map();
  for (const { name, address, kind } of image.symbols) if (kind === wanted && name !== "") addTo(found, name, address);
  return found;
}
