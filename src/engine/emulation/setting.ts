import type { Address } from "../../shared/index.ts";
import { shapeOf } from "../values/shape.ts";
import type { OpenImage } from "../openImage.ts";
import { parseArgument } from "./argument.ts";
import { integerBytes } from "../run/integers.ts";

/** What a place of the image has before the function runs: some bytes, or the address of something in the image. */
export type Setting = { at: Address } & ({ kind: "bytes"; bytes: Uint8Array } | { kind: "pointer"; to: Address });

/** Reads `count=3`, `buffer=text:hello`, `0x4020=bytes:00ff` or `handler=main`. */
export function parseSetting(open: OpenImage, text: string): Setting | { problem: string } {
  const [, place, value] = /^([^=]+)=(.+)$/s.exec(text) ?? [];
  if (place === undefined) return { problem: `${text} does not say what to set. It can be count=3 or 0x4020=bytes:00ff` };
  const found = open.names.find(place).filter((at) => open.memory.mappingOf(at));
  if (found.length !== 1) return { problem: found.length === 0 ? `there is nothing at ${place}` : `more than one thing has the name ${place}. Use an address` };
  const at = found[0]!;
  const argument = parseArgument(value!, open.names);
  if ("problem" in argument) return argument;
  if (argument.kind === "memory" && argument.parts?.length) return { problem: `${value} has an address in it, and only an argument can have one` };
  if (argument.kind === "memory") return { at, kind: "bytes", bytes: argument.bytes };
  if (argument.kind === "address") return { at, kind: "pointer", to: argument.at };

  const variable = open.variables.at(at);
  const shape = variable && variable.address === at ? shapeOf(open.debug.types, variable.type) : null;
  const isInteger = shape?.kind === "number" ? shape.format !== "float" : shape?.kind === "enum" || shape?.kind === "pointer";
  if (argument.kind === "float" || !isInteger || variable!.size > 8) return { problem: `the file does not say that ${place} is a whole number. Give its bytes, such as ${place}=bytes:0300` };
  const bits = variable!.size * 8;
  if (argument.value >= 1n << BigInt(bits) || argument.value < -(1n << BigInt(bits - 1))) return { problem: `${value} does not fit in ${place}` };
  return { at, kind: "bytes", bytes: integerBytes(argument.value).slice(0, variable!.size) };
}
