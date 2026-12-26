import type { Instruction } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { numberText } from "../values/simpleValue.ts";

/** One number with a fraction, of 4 bytes (`ss`) or 8 (`sd`). The first one of a conversion is what it reads. */
const READS_FLOAT = /^v?(?:mov|add|sub|mul|div|min|max|sqrt|u?comi|round|cvtt?|cmp\w*|fn?m(?:add|sub)(?:132|213|231))s([sd])(?:2\w+)?$/;
/** Programs do not have numbers further from 1, and other data often looks like one. */
const [SMALLEST, LARGEST] = [1e-60, 1e60];

/** The number that an instruction reads from data that never changes, as in `mulsd xmm0, qword ptr [rip + 0x2000]`: `0.5`. */
export function floatRead({ memory }: OpenImage, { memory: at, operation, writesMemory }: Instruction, mnemonic: string): { address: Address; text: string } | null {
  if (at === null || operation.kind === "address" || writesMemory || memory.canChange(at)) return null;
  const letter = READS_FLOAT.exec(mnemonic)?.[1];
  if (letter === undefined) return null;
  const size = letter === "s" ? 4 : 8;
  const bytes = memory.read(at, size);
  if (bytes.length < size || memory.isWritten(at, size)) return null;
  const text = numberText({ kind: "number", name: "", format: "float", size: BigInt(size) }, { bits: null }, Uint8Array.from(bytes));
  const value = Math.abs(Number(text));
  if (value !== 0 && !(value >= SMALLEST && value <= LARGEST)) return null;
  return { address: at, text: /^-?\d+$/.test(text!) ? `${text}.0` : text! };
}
