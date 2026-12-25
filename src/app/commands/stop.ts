import type { MemoryAnswer, ProgramStop } from "../../engine/index.ts";
import { hex } from "../../shared/index.ts";
import { Item, type Row } from "../output.ts";

/** One stop of the program of `run`. */
export function describeStop({ address, calls, registers, memory, ...stop }: ProgramStop): Row {
  const { process, stopped, variables, threads, output, notes } = stop;
  return {
    process, stopped, address: address && hex(address),
    calls: calls.map(({ where, address }) => new Item({ where, address: address && hex(address) }, address === null || where === hex(address) ? where : `${where}  ${hex(address)}`)),
    variables,
    registers: registers.map(({ label, value, meaning }) => new Item({ name: label, value, meaning }, `${label} = ${value}${meaning === null ? "" : `  ${meaning}`}`)),
    memory: memory.map(memoryItem),
    threads, output, notes,
  };
}

/** The bytes in one line as in a hex dump, or one line for each instruction. */
function memoryItem({ read, address, bytes, cutFrom, code, problem }: MemoryAnswer): Item {
  const at = address && hex(address);
  const place = at === null || read === at ? read : `${read} = ${at}`;
  const letters = bytes && Buffer.from(bytes).toString("latin1").replace(/[^ -~]/g, ".");
  const answer = { read, address: at, bytes: bytes && bytes.toHex(), text: letters, code: code.map((line) => ({ ...line, address: hex(line.address) })), problem };
  if (problem !== null) return new Item(answer, `${place}: ${problem}`);
  if (bytes) return new Item(answer, `${place}: ${bytes.toHex().replace(/(..)(?=.)/g, "$1 ")}  ${letters}${cutFrom === null ? "" : ` (the first ${bytes.length} of ${cutFrom})`}`);
  return new Item(answer, [`${place}, as code:`, ...code.map(({ address, instruction, note }) => `    ${hex(address)}  ${instruction}${note === null ? "" : `  ; ${note}`}`)].join("\n"));
}
