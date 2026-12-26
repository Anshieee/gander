import type { Operand } from "../../decoder/index.ts";
import { type Address, address, hex } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import { describeAddress } from "../listing/reference.ts";
import type { OpenImage } from "../openImage.ts";
import { insideVariable } from "../values/insideVariable.ts";
import type { Node } from "./node.ts";
import type { Step } from "./valueFlow.ts";

/**
 * For `table[i - 1]` the compiler can use an address before the table, which is in the variable before it. So the last bytes
 * of a variable say nothing about which one it is.
 */
const NOT_SURE = 16n;

/**
 * An element of a variable, such as `table[...]` for `[rax*8 + 0x5100]`, or for `[rcx + rax*8]` when the code put the address in `rcx`.
 * `null`: it is not one, or gander only knows what the instruction already says.
 */
export function elementText(open: OpenImage, { switches }: CodeFunction, { instruction: { access, operation }, base, index }: Step): string | null {
  const operand = access ?? (operation.kind === "address" ? operation.of : null);
  if (!operand) return null;
  const fixed = fixedPlace(open, operand);
  const start = fixed ?? placeInRegister(operand, base, index);
  // A register can also have a number that is no address.
  if (start === null || open.memory.mappingOf(start) === null) return null;
  const at = fixed ?? address(BigInt.asUintN(64, start + operand.displacement));
  if (switches.some(({ table }) => table === at)) return null;
  const name = fixed !== null ? nameAt(open, at) : nameFrom(open, start, at) ?? `${hex(at)}[...]`;
  return name && `${access ? "" : "&"}${name}`;
}

/** The address in the instruction itself, which only happens in an image that never moves. */
function fixedPlace({ code, memory }: OpenImage, { base, index, displacement }: Operand): Address | null {
  if (!memory.fixedAddress || (base === null && index === null) || displacement <= 0n) return null;
  const at = address(displacement);
  return memory.mappingOf(at) !== null && code.isData(at) && !memory.isFileTable(at) ? at : null;
}

/** For `[rdi + rax]` the compiler can put the address in either of the two. */
function placeInRegister({ index: register }: Operand, base: Node | null, index: Node | null): Address | null {
  if (register === null) return null;
  if (base?.source.kind === "globalAddress") return base.source.at;
  return index?.source.kind === "globalAddress" ? index.source.at : null;
}

/** The code says that it starts to count at `start`, so that is the variable also for a place before it. */
function nameFrom(open: OpenImage, start: Address, at: Address): string | null {
  const name = at < start ? null : nameAt(open, at);
  return name ?? nameAt(open, start)?.replace("[...]", `${at < start ? "-" : "+"}${hex(at < start ? start - at : at - start)}[...]`) ?? null;
}

function nameAt(open: OpenImage, at: Address): string | null {
  const reference = describeAddress(open, at);
  switch (reference.kind) {
    case "import": return `${reference.import.sourceName}[...]`;
    case "symbol": return `${reference.name}[...]`;
    // The end of another text can be before a table.
    case "string": return open.memory.read(address(at - 1n), 1)[0] === 0 ? `${JSON.stringify(reference.text)}[...]` : null;
    case "function": case "inside": case "switch": return null;
    case "address": {
      const variable = open.variables.at(at) ?? open.names.sizedAt(at);
      if (!variable || at + NOT_SURE >= variable.address + BigInt(variable.size ?? 0)) return null;
      const name = insideVariable(open, at);
      if (name === null) return null;
      // `items[0].name` is the member of any of them.
      const last = name.lastIndexOf("[");
      return last < 0 ? `${name}[...]` : `${name.slice(0, last)}[...]${name.slice(name.indexOf("]", last) + 1)}`;
    }
  }
}
