import { type Address, hex } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import type { Use } from "./findUses.ts";

export interface UseText {
  /** "address": the code computes the address, for example to give it to a function. */
  how: "call" | "jump" | "read" | "write" | "address" | "pointer";
  /** The function, the part of one, the variable or the section that has the use. */
  where: string;
  /** How far the use is from the start of `where`. */
  offset: number;
}

export function describeUse(open: OpenImage, { from, kind }: Use): UseText {
  const { code, functions, image, names, variables } = open;
  if (kind === "pointer") {
    const variable = variables.at(from);
    if (variable?.name) return { how: "pointer", where: variable.name, offset: Number(from - variable.address) };
    const section = image.sections.find(({ address, size }) => address !== null && from >= address && from < address + size);
    return { how: "pointer", where: names.at(from) ?? section?.name ?? "data", offset: names.at(from) || !section ? 0 : Number(from - section.address!) };
  }
  const start = functions.partOf(from) ?? from;
  const { flow, writesMemory, operation } = code.block(code.positionOf(from)!)[0]!;
  const how = flow.kind === "call" ? "call" : flow.kind === "jump" || flow.kind === "conditionalJump" ? "jump"
    : operation.kind === "address" ? "address" : writesMemory ? "write" : "read";
  return { how, where: names.ofFunction(start), offset: Number(from - start) };
}

/** Such as `main+0x12`. */
export const placeText = ({ where, offset }: Pick<UseText, "where" | "offset">) => (offset === 0 ? where : `${where}+${hex(BigInt(offset))}`);

/** Such as `main+0x12`. Code that no function has, such as what comes after `int3`, only has its address. */
export function codePlaceText({ functions, names }: OpenImage, at: Address): string {
  const start = functions.partOf(at);
  return start === null ? hex(at) : placeText({ where: names.ofFunction(start), offset: Number(at - start) });
}
