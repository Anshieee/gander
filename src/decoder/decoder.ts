import { join } from "node:path";
import { type Address, address } from "../shared/index.ts";
import type { Flow, Instruction, InstructionText } from "./instruction.ts";

/** Must match `Record` in capstone/decode.c. */
const RECORD_SIZE = 24;
const MAX_RECORDS = 256;
const HAS_TARGET = 1;
const HAS_MEMORY = 2;
const TEXT_SIZE = 256;

interface Exports {
  memory: WebAssembly.Memory;
  malloc(size: number): number;
  decode_block(code: number, length: number, address: bigint, records: number, capacity: number): number;
  format(code: number, length: number, address: bigint, text: number): void;
  _initialize(): void;
}

/** A range of code that is ready to decode. Offsets count from its first byte. */
export interface LoadedCode {
  /**
   * The instructions from an offset until the code cannot continue at the next one. A long
   * block comes in parts: then the last instruction continues at the next offset.
   */
  block(offset: number): Instruction[];
  text(offset: number): InstructionText;
}

export interface Decoder { load(start: Address, bytes: Uint8Array): LoadedCode }

export async function openDecoder(): Promise<Decoder> {
  const module = await WebAssembly.compile(await Bun.file(join(import.meta.dir, "capstone/capstone.wasm")).arrayBuffer());
  // The C library asks for functions to write files. Capstone only uses them to report its own bugs.
  const imports: Record<string, Record<string, () => number>> = {};
  for (const { module: from, name } of WebAssembly.Module.imports(module)) (imports[from] ??= {})[name] = () => 0;
  const exports = (await WebAssembly.instantiate(module, imports)).exports as unknown as Exports;
  exports._initialize();
  const records = exports.malloc(RECORD_SIZE * MAX_RECORDS);
  const text = exports.malloc(TEXT_SIZE);

  return {
    load(start, bytes) {
      const code = exports.malloc(bytes.length);
      new Uint8Array(exports.memory.buffer).set(bytes, code);
      return {
        block(offset) {
          const count = exports.decode_block(code + offset, bytes.length - offset, start + BigInt(offset), records, MAX_RECORDS);
          const view = new DataView(exports.memory.buffer, records);
          return Array.from({ length: count }, (_, i) => readRecord(view, i * RECORD_SIZE, offset));
        },
        text(offset) {
          exports.format(code + offset, bytes.length - offset, start + BigInt(offset), text);
          const [mnemonic, operands] = new TextDecoder().decode(new Uint8Array(exports.memory.buffer, text, TEXT_SIZE)).split("\0");
          return { mnemonic: mnemonic!, operands: operands! };
        },
      };
    },
  };
}

function readRecord(view: DataView, at: number, base: number): Instruction {
  const has = view.getUint8(at + 22);
  const target = has & HAS_TARGET ? address(view.getBigUint64(at, true)) : null;
  return {
    offset: base + view.getUint32(at + 16, true),
    size: view.getUint8(at + 20),
    flow: readFlow(view.getUint8(at + 21), target),
    memory: has & HAS_MEMORY ? address(view.getBigUint64(at + 8, true)) : null,
  };
}

/** The numbers are the enum `Flow` in capstone/decode.c. */
function readFlow(flow: number, to: Address | null): Flow {
  switch (flow) {
    case 0: return { kind: "next" };
    case 1: return { kind: "jump", to };
    case 2: return { kind: "conditionalJump", to };
    case 3: return { kind: "call", to };
    case 4: return { kind: "return" };
    case 5: return { kind: "stop" };
    case 6: return { kind: "invalid" };
    default: throw new Error(`capstone/decode.c gave the unknown flow ${flow}`);
  }
}
