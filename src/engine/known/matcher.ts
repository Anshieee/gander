import type { Address } from "../../shared/index.ts";
import { Candidates } from "./candidates.ts";
import type { Library, Part } from "./library.ts";
import type { Program } from "./program.ts";

/** A function with fewer bytes of its own can be the same as one of the program by chance. */
const ENOUGH = 32;
/** Under this, it can also use the same things by chance: a function that only calls `fopen` is not always `setmntent`. */
const VERY_FEW = 16;
/** How many functions away another one is around it. */
const NEAR = 4;
/** How many functions a library can have between two that are near in the program: the linker can leave some out. */
const GAP = 12;
/** How many functions around one have to be the next ones of the library: for a template, and to say that the library is there. */
const ROW_OF_COPIES = 4, ROW = 2;

/** Something of a library in the program. */
export interface Match {
  /** The first one is the one to show. The others are of the same function, or of one with the same code. */
  names: readonly string[];
  library: Library;
  /** The library uses it and does not have it, such as `main`. */
  isOutside: boolean;
  /** "code": its bytes are the same. "use": they are not, but something that is known uses it. */
  by: "code" | "use";
  /** The library has to be there. */
  isProof: boolean;
}

/** One thing of one library: a part, or a name that the library uses and does not have. */
interface Thing { names: readonly string[]; library: Library; part: Part | null }

/** `things`: the numbers of those that it can be. They have a name in common, or nothing tells them apart. */
interface Known { things: readonly number[]; by: Match["by"] }

/** Where something goes in the program, and the number of the thing that the library has there. */
type Target = readonly [place: number, thing: number];

/** Decides which functions and variables of a program come from some libraries. In doubt, it says nothing. */
export class Matcher {
  private readonly things: Thing[] = [];
  /** The parts that have each name, in all the libraries. */
  private readonly owners = new Map<string, number[]>();
  /** Where the things of each library start. */
  private readonly firsts = new Map<Library, number>();
  private readonly starts: readonly number[];
  private readonly positions: ReadonlyMap<number, number>;
  private readonly candidates = new Map<number, number[]>();
  private readonly known = new Map<number, Known>();
  /** Those of `known` whose uses are in `votes`. */
  private readonly followed = new Set<number>();
  /** What the known code says about the places that it uses, by the name. */
  private readonly votes = new Map<number, Map<string, readonly number[]>>();
  /** Where each thing is, for those that are known. */
  private readonly places = new Map<number, number[]>();
  /** Two places had the same name, so neither can have it. */
  private readonly refused = new Set<number>();
  private readonly targets = new Map<number, Map<number, readonly Target[]>>();

  /** `starts`: of the functions, in order. `realStart`: what a stub jumps to. */
  constructor(private readonly program: Program, starts: readonly Address[], libraries: readonly Library[], private readonly realStart: (at: Address) => Address) {
    this.starts = starts.map((start) => program.placeOf(start));
    this.positions = new Map(this.starts.map((start, index) => [start, index]));
    for (const library of libraries) {
      this.firsts.set(library, this.things.length);
      for (const part of library.parts) this.things.push({ names: part.names, library, part });
      for (const name of library.outside) this.things.push({ names: [name], library, part: null });
    }
    for (const [thing, { names, part }] of this.things.entries()) for (const name of part ? names : []) {
      const same = this.owners.get(name);
      if (same) same.push(thing);
      else this.owners.set(name, [thing]);
    }
    const finder = new Candidates(program, this.things.map(({ part }) => part));
    for (const start of this.starts) {
      const found = finder.at(start);
      if (found.length > 0) this.candidates.set(start, found);
    }
  }

  find(): Map<Address, Match> {
    this.startWithCode();
    for (let isNew = true; isNew;) {
      isNew = this.followUses();
      isNew = this.confirmCode() || isNew;
      this.refuseRepeated();
      isNew = this.nameNeighbors() || isNew;
    }
    return new Map([...this.known].map(([at, { things, by }]) => {
      const known = things.map((thing) => this.things[thing]!);
      const { library, part } = known.find(({ part }) => part) ?? known[0]!;
      return [this.program.addressOf(at), { names: this.commonNames(things), library, isOutside: part === null, by, isProof: by === "code" && things.some((thing) => this.things[thing]!.part?.isCopied === false && this.rowAround(at, thing) >= ROW) }];
    }));
  }

  /** The functions that are long enough to be sure without anything else. */
  private startWithCode(): void {
    for (const [at, things] of this.candidates) {
      if (things.some((thing) => this.things[thing]!.part!.fixed >= ENOUGH && this.isAlone(at, thing)) && this.commonNames(things).length > 0) this.give(at, things);
    }
    this.refuseRepeated();
  }

  /** false: it is a template or an inline function of C++, which can be the same for another type, and the functions around it are not of the library. */
  private isAlone(at: number, thing: number): boolean {
    return !this.things[thing]!.part!.isCopied || this.rowAround(at, thing) >= ROW_OF_COPIES;
  }

  /** How many functions around a place can be the ones around a function in its library, in the same order: the linker copies whole objects. */
  private rowAround(at: number, thing: number): number {
    const position = this.positions.get(at)!;
    const { library } = this.things[thing]!;
    let count = 0;
    for (let step = -NEAR; step <= NEAR; step++) {
      const others = step === 0 ? undefined : this.candidates.get(this.starts[position + step] ?? NaN);
      if (others?.some((other) => (other - thing) * Math.sign(step) > 0 && Math.abs(other - thing) <= GAP && this.things[other]!.library === library)) count++;
    }
    return count;
  }

  /** What a known function uses has the name that the library says. */
  private followUses(): boolean {
    const asked = new Set<number>();
    for (const [at, { things }] of this.known) {
      if (this.followed.has(at)) continue;
      const possible = things.filter((thing) => (this.things[thing]!.part?.kind === "data" || this.candidates.get(at)?.includes(thing)) && this.agrees(at, thing));
      if (possible.length <= 1 || things.length === 1) this.followed.add(at);
      if (possible.length === 0) continue;
      const [first, ...others] = possible.map((thing) => new Map(this.targetsOf(at, thing)));
      for (const [to, target] of first!) {
        if (this.known.has(to) || this.refused.has(to)) continue;
        const targets = [...new Set([target, ...others.flatMap((other) => other.get(to) ?? [])])];
        const [name] = others.every((other) => other.has(to)) ? this.commonNames(targets) : [];
        if (name === undefined) continue; // they do not all say it
        const said = this.votes.get(to);
        if (!said) this.votes.set(to, new Map([[name, targets]]));
        else if (!said.has(name)) said.set(name, targets);
        asked.add(to);
      }
    }
    let isNew = false;
    for (const to of asked) {
      const [things, other] = this.votes.get(to)!.values();
      if (other === undefined) isNew = this.give(to, things!) || isNew;
    }
    return isNew;
  }

  /** A short function is sure when it uses something that is known, or when the functions around it are of the same library: the linker puts them together. */
  private confirmCode(): boolean {
    let isNew = false;
    for (const [at, things] of this.candidates) {
      if (this.known.has(at) || this.refused.has(at)) continue;
      const around = this.libraryAround(at);
      const possible = things.filter((thing) => {
        const { library, part } = this.things[thing]!;
        const isSure = library.name === around || (part!.fixed >= VERY_FEW && this.isAlone(at, thing) && this.targetsOf(at, thing).some(([to]) => this.known.has(to)));
        return isSure && this.agrees(at, thing);
      });
      if (possible.length > 0 && this.commonNames(possible).length > 0) isNew = this.give(at, possible) || isNew;
    }
    return isNew;
  }

  /** The library of the known functions right before and after a function, when it is the same one. */
  private libraryAround(at: number): string | null {
    const position = this.positions.get(at)!;
    const nameFrom = (step: number) => {
      for (let i = 1; i <= NEAR; i++) {
        const known = this.known.get(this.starts[position + i * step] ?? NaN);
        if (known) return this.things[known.things[0]!]!.library.name;
      }
      return null;
    };
    const before = nameFrom(-1);
    return before !== null && before === nameFrom(1) ? before : null;
  }

  /** The linker does not change the distances in a section of an object, so the functions next to a known one are there too. */
  private nameNeighbors(): boolean {
    let isNew = false;
    for (const [at, { things: [thing], by }] of this.known) {
      const { part } = this.things[thing!]!;
      if (part?.kind !== "code" || by !== "code") continue;
      for (const step of [-1, 1]) {
        const other = this.things[thing! + step]?.part;
        if (other?.section !== part.section) continue;
        const there = at + other.offset - part.offset;
        if (!this.candidates.get(there)?.includes(thing! + step) || !this.agrees(there, thing! + step)) continue;
        // Another version can have another `return 0` there, so the function after it has to be known too.
        const next = this.things[thing! + 2 * step]?.part;
        const isBetween = next?.section === part.section && this.known.get(at + next.offset - part.offset)?.things.includes(thing! + 2 * step);
        if (other.fixed >= VERY_FEW || isBetween) isNew = this.give(there, [thing! + step]) || isNew;
      }
    }
    return isNew;
  }

  private give(at: number, given: readonly number[]): boolean {
    if (this.known.has(at) || this.refused.has(at)) return false;
    const things = this.withOwners(at, given);
    this.known.set(at, { things, by: things.some((thing) => this.candidates.get(at)?.includes(thing)) ? "code" : "use" });
    for (const thing of things) {
      const places = this.places.get(thing);
      if (places) places.push(at);
      else this.places.set(thing, [at]);
    }
    return true;
  }

  /** What a library uses and does not have can be in another one, as the `strlen` that zlib calls is in glibc. The one with the same code comes first. */
  private withOwners(at: number, things: readonly number[]): readonly number[] {
    if (things.some((thing) => this.things[thing]!.part)) return things;
    const owners = this.owners.get(this.things[things[0]!]!.names[0]!) ?? [];
    const same = owners.filter((thing) => this.candidates.get(at)?.includes(thing));
    return same.length > 0 ? same : owners.length > 0 ? owners : things;
  }

  /** A library is in a program only once. Two functions of it can be the same, and then there can be two places. */
  private refuseRepeated(): void {
    const wrong = [...this.places].flatMap(([thing, places]) => {
      if (places.length <= 1) return [];
      const { library } = this.things[thing]!;
      return places.filter((at) => places.length > this.known.get(at)!.things.filter((other) => this.things[other]!.library === library).length);
    });
    for (const at of new Set(wrong)) {
      for (const thing of this.known.get(at)!.things) this.places.set(thing, this.places.get(thing)!.filter((place) => place !== at));
      this.known.delete(at);
      this.refused.add(at);
    }
  }

  /** All that it uses is what is known about those places. */
  private agrees(at: number, thing: number): boolean {
    return this.targetsOf(at, thing).every(([to, target]) => {
      const known = this.known.get(to);
      if (!known || known.things.includes(target)) return true;
      const { library, names } = this.things[target]!;
      if (known.things.some((other) => this.things[other]!.library === library)) return false;
      return this.commonNames(known.things).some((name) => names.includes(name));
    });
  }

  private targetsOf(at: number, thing: number): readonly Target[] {
    let ofPlace = this.targets.get(at);
    if (!ofPlace) this.targets.set(at, ofPlace = new Map());
    let targets = ofPlace.get(thing);
    if (!targets) {
      const { library, part } = this.things[thing]!;
      const first = this.firsts.get(library)!;
      ofPlace.set(thing, targets = (part?.links ?? []).flatMap((link): Target[] => {
        const to = link.target === null ? null : this.program.follow(at, link);
        // The address of something that is not in the program is 0, or a small number that many have.
        return to === null || !this.program.isInMemory(to) ? [] : [[this.behindStub(to), first + link.target!]];
      }));
    }
    return targets;
  }

  private behindStub(to: number): number {
    return this.positions.has(to) ? this.program.placeOf(this.realStart(this.program.addressOf(to))) : to;
  }

  /** All of them have these names. When nothing tells them apart, as with `fseek` and `fseeko`, any name is right. */
  private commonNames(things: readonly number[]): readonly string[] {
    const { names } = this.things[things[0]!]!;
    if (things.length === 1) return names;
    const common = names.filter((name) => things.every((thing) => this.things[thing]!.names.includes(name)));
    if (common.length > 0) return common;
    return things.every((thing) => this.isSame(things[0]!, thing)) ? things.flatMap((thing) => this.things[thing]!.names) : [];
  }

  private isSame(one: number, other: number): boolean {
    const [a, b] = [this.things[one]!, this.things[other]!];
    if (a.library !== b.library || !a.part || !b.part || a.part.fixed < VERY_FEW || a.part.hash !== b.part.hash || a.part.links.length !== b.part.links.length) return false;
    return a.part.links.every(({ at, target }, index) => {
      const link = b.part!.links[index]!;
      return at === link.at && target !== null && target === link.target;
    });
  }
}
