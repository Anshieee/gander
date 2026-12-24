import type { Register } from "../../decoder/index.ts";
import { type Prototype, readPrototypes, type TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { conventionAt } from "../inference/convention.ts";
import { isRecord, shapeOfTyped, type Typed } from "../inference/typed.ts";
import type { ValueFlow } from "../inference/valueFlow.ts";
import type { OpenImage } from "../openImage.ts";
import type { Parameters } from "./parameters.ts";

/**
 * Parameters that take one general register: numbers, pointers and references, also to a function. The compiler writes no other type in this way.
 * A pointer to a method takes two, and a function in `Holder<void (*)(int)>` says nothing about the `Holder`.
 */
const IN_REGISTER = /^(bool|char|signed char|unsigned char|short|unsigned short|int|unsigned int|long|unsigned long|long long|unsigned long long|wchar_t|char(8|16|32)_t)$|^(?!.*::\*\)).*[*&]( const)?$|^[^<(]*\((\*|&)\)[([]/;
const IN_VECTOR = /^(float|double)$/;
/** `Shape*`, `Shape const&`: the address of a record. */
const TO_RECORD = /^(.*?[^*& ])( const)?(\*|&&?)( const)?$/;

/**
 * `static` functions (`L4draw`), and those of a namespace without a name or inside of another function. The compiler can give them a member in the place of the
 * record, with the same name for the symbol. The linker makes other functions local too, but does not change them,
 * and a function in a table of virtual functions must take what its callers give.
 */
const OF_ONE_FILE = /^_ZZ|L\d|_GLOBAL__N_/;

/** A name of C++ says that a function has the address of a record in a register. */
export interface NamedRecord { register: Register; target: Typed }

/** What says where the parameters of a function are: its name, or only that a class has it in its table of virtual functions. */
interface Named { scope: string; isVirtual: boolean; prototype: Prototype | null; isForBase: boolean; isLocal: boolean }

/**
 * Finds the records that somebody declared in the names of functions of C++: `Shape::grow(Square const&)` has a `Shape` in rdi and
 * a `Square` in rsi. A name does not say if a method is static, or if the caller gives in rdi the place for the
 * result. The code says it, and when it does not, the function is left out. Works in small steps.
 */
export function* findNamedRecords(open: OpenImage, types: TypeTable, flowAt: (start: Address) => ValueFlow | null, parameters: Parameters): Generator<void, Map<Address, NamedRecord[]>> {
  const found = new Map<Address, NamedRecord[]>();
  const functions = findNames(open, types);
  const recordOf = matchRecords(types, [...functions.values()]);
  for (const [start, named] of functions) {
    const texts = named.prototype?.parameters ?? [];
    const own = recordOf(named.scope);
    if (!own && !texts.some((text) => recordOf(targetOf(text)))) continue;
    const flow = conventionAt(open, start).language === "C" ? flowAt(start) : null;
    const registers = conventionAt(open, start).arguments;
    const first = flow && firstParameter(named, flow, (index) => parameters.has(start, registers[index]!));
    yield;
    if (first === null) continue;
    const records: NamedRecord[] = own && first.object !== null ? [{ register: registers[first.object]!, target: own }] : [];
    let index = first.parameter ?? registers.length;
    for (const text of texts) {
      if (IN_VECTOR.test(text)) continue;
      if (!IN_REGISTER.test(text) || index >= registers.length) break; // the next ones could be anywhere
      const target = recordOf(targetOf(text));
      if (target) records.push({ register: registers[index]!, target });
      index++;
    }
    // The compiler can leave anything in a register that the function does not use.
    const used = records.filter(({ register }) => parameters.has(start, register));
    if (used.length > 0) found.set(start, used);
  }
  return found;
}

const targetOf = (text: string) => TO_RECORD.exec(text)?.[1] ?? "";

/**
 * The places of the object and of the first parameter in the registers of the arguments. null: there is none, or it is not known.
 * A function with a hidden place for its result always gives it back, so then `rdi` has it and not the object. But a method can also
 * give back its object, and only a register more than those of its parameters shows which one it is. A function
 * that ends in a jump to another one does not show what it gives back.
 */
function firstParameter({ scope, isVirtual, prototype, isForBase, isLocal }: Named, flow: ValueFlow, reads: (index: number) => boolean): { object: number | null; parameter: number | null } | null {
  const texts = prototype?.parameters;
  const count = texts?.every((text) => IN_REGISTER.test(text) || IN_VECTOR.test(text)) ? texts.filter((text) => IN_REGISTER.test(text)).length : null;
  const readsAfter = (more: number) => count !== null && count + more < 6 && reads(count + more);
  const results = [...flow.results.values()];
  // With the whole program at hand, the compiler can also take out the parameters without a use, and move the others.
  if (isLocal && !isVirtual && !readsAfter(scope === "" ? -1 : 0)) return null;
  // The constructor for a class that comes from this one can also get a table, before its parameters.
  if (prototype?.proof === "constructor") return { object: 0, parameter: isForBase ? null : 1 };
  const object = scope === "" ? null : 0;
  if (results.length === 0 || results.includes(flow.start[7]!)) {
    if (object === null) return readsAfter(0) ? { object, parameter: 1 } : null;
    return readsAfter(1) ? { object: 1, parameter: 2 } : null;
  }
  if (object === null) return { object, parameter: 0 };
  return isVirtual || prototype?.proof === "method" || readsAfter(0) ? { object, parameter: 1 } : null;
}

/** The functions with a name that has the one of a declared record. The others are most of a large program. */
function findNames({ image, classes, functions }: OpenImage, types: TypeTable): Map<Address, Named> {
  const declared = new Set([...recordsOf(types).keys()].map(lastPart));
  const hasDeclared = (encoded: string) => [...encoded.matchAll(/\d{1,3}(?!\d)/g)].some(({ 0: size, index }) => {
    const from = index + size.length;
    // The first digits can be of something else.
    return Array.from(size, (_, skip) => Number(size.slice(skip))).some((length) => declared.has(encoded.slice(from, from + length)));
  });
  const encoded = Map.groupBy(image.symbols.filter(({ kind, name, binding, address }) => kind === "function" && name.startsWith("_Z") && !(binding === "local" && OF_ONE_FILE.test(name) && classes.nameAt(address) === null)), ({ address }) => address);
  // A function that only jumps to another one has nothing of its own to look at.
  for (const [at, symbols] of encoded) if (functions.realStart(at) !== at || !symbols.some(({ name }) => hasDeclared(name))) encoded.delete(at);
  const prototypes = readPrototypes([...encoded.values()].flat().map(({ name }) => name));
  const found = new Map<Address, Named>();
  for (const [at, symbols] of encoded) {
    const [prototype, ...others] = symbols.flatMap(({ name }) => prototypes.get(name) ?? []);
    // The linker can put functions with equal code at one address.
    if (prototype && others.every((other) => Bun.deepEquals(other, prototype))) found.set(at, { scope: prototype.scope, isVirtual: classes.nameAt(at) !== null, prototype, isForBase: symbols.every(({ name }) => /CI?2/.test(name)), isLocal: symbols.every(({ binding }) => binding === "local") });
  }
  const written = new Set(image.symbols.map(({ address }) => address));
  // When the table of its base is not here, a function of a class can be one of the base.
  const tables = new Map(classes.all.map(({ typeInfo, table }) => [typeInfo, table]));
  const isWhole = new Map(classes.all.map(({ name, bases, base }) => [name, bases.length === 0 || (base !== null && tables.get(base) != null)]));
  for (const { virtual } of classes.all) for (const at of virtual) {
    const scope = at === null || written.has(at) ? undefined : /^(.*)::virtual_\d+$/.exec(classes.nameAt(at) ?? "")?.[1];
    if (scope !== undefined && isWhole.get(scope) && declared.has(lastPart(scope))) found.set(at!, { scope, isVirtual: true, prototype: null, isForBase: false, isLocal: false });
  }
  return found;
}

/**
 * The record for the name of a class. C has no namespaces, so `struct Shape` is also `gfx::Shape` when the functions have no other `Shape`.
 * A template is never one: `Box<int>` and `Box<char>` have different members.
 */
function matchRecords(types: TypeTable, functions: readonly Named[]): (name: string) => Typed | null {
  const known = recordsOf(types);
  const names = new Set(functions.flatMap(({ scope, prototype }) => [scope, ...(prototype?.parameters.map(targetOf) ?? [])]));
  const byLast = Map.groupBy([...names].filter((name) => !name.endsWith(">")), lastPart);
  return (name) => known.get(name) ?? (byLast.get(lastPart(name))?.length === 1 && !name.endsWith(">") ? known.get(lastPart(name)) ?? null : null);
}

/** The records with members, by name. In C it can be the one of a `typedef`. */
function recordsOf(types: TypeTable): Map<string, Typed> {
  const found = new Map<string, Typed>();
  for (const id of types.ids) {
    const type = types.get(id);
    const shape = shapeOfTyped({ types, id });
    if (!("name" in type) || type.name === null || !isRecord(shape) || shape.kind === "union" || shape.size === null) continue;
    if (!found.has(type.name) || (type.kind !== "alias" && types.get(found.get(type.name)!.id).kind === "alias")) found.set(type.name, { types, id });
  }
  return found;
}

/** `Shape` for `gfx::Shape`, and `Box` for `gfx::Box<gfx::Shape>`. */
function lastPart(name: string): string {
  let [depth, end, from] = [0, name.length, 0];
  for (let at = name.length - 1; at >= 0; at--) {
    if (name[at] === ">") depth++;
    else if (name[at] === "<" && --depth === 0 && end === name.length) end = at;
    else if (depth === 0 && name[at] === ":") {
      from = at + 1;
      break;
    }
  }
  return name.slice(from, end);
}
