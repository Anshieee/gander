import { type Address, hex } from "../../shared/index.ts";
import { numberIn } from "../discovery/numberReference.ts";
import type { NamedEntry } from "../entries/namedEntries.ts";
import type { OpenImage } from "../openImage.ts";
import type { Use } from "./findUses.ts";

export interface UseText {
  /** "address": the code computes the address, for example to give it to a function. */
  how: "call" | "jump" | "read" | "write" | "address" | "pointer";
  /** The function, the part of one, the variable or the section that has the use. */
  where: string;
  /** How far the use is from the start of `where`. */
  offset: number;
  /** The record of a table that has the pointer. */
  entry: NamedEntry | null;
}

export function describeUse(open: OpenImage, { from, to, kind }: Use): UseText {
  const { code, functions, image, names, variables } = open;
  if (kind === "pointer") {
    const entry = open.entries.at(from);
    const variable = variables.at(from);
    if (variable?.name) return { how: "pointer", where: variable.name, offset: Number(from - variable.address), entry };
    const section = image.sections.find(({ address, size }) => address !== null && from >= address && from < address + size);
    return { how: "pointer", where: names.at(from) ?? section?.name ?? hex(from), offset: names.at(from) || !section ? 0 : Number(from - section.address!), entry };
  }
  const start = functions.partOf(from) ?? from;
  const instruction = code.block(code.positionOf(from)!)[0]!;
  const { flow, writesMemory, operation } = instruction;
  // `mov qword ptr [rax], 0x401000` writes what is in rax, and takes the address of the function.
  const isNumber = instruction.memory !== to && numberIn(instruction, open.memory) === to;
  const how = flow.kind === "call" ? "call" : flow.kind === "jump" || flow.kind === "conditionalJump" ? "jump"
    : operation.kind === "address" || isNumber ? "address" : writesMemory ? "write" : "read";
  return { how, where: names.ofFunction(start), offset: Number(from - start), entry: null };
}

/** Such as `entry "echo"` for the pointer to a function, and `name of sub_414650` for the one to its name. */
export const entryText = ({ names }: OpenImage, entry: NamedEntry): string => (entry.pointsTo === "function" ? `entry ${JSON.stringify(entry.name)}` : `name of ${names.ofFunction(entry.function)}`);

/** Such as `main+0x12`. */
export const placeText = ({ where, offset }: Pick<UseText, "where" | "offset">) => (offset === 0 ? where : `${where}+${hex(BigInt(offset))}`);

/** Such as `main+0x12`. Code that no function has, such as what comes after `int3`, only has its address. */
export function codePlaceText({ functions, names }: OpenImage, at: Address): string {
  const start = functions.partOf(at);
  return start === null ? hex(at) : placeText({ where: names.ofFunction(start), offset: Number(at - start) });
}
