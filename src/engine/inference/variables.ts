import type { Register } from "../../decoder/index.ts";
import type { DebugFunction, DebugVariable, Place, TypeTable } from "../../loaders/index.ts";
import type { Address } from "../../shared/index.ts";
import { partAt, type Typed, type Width } from "./typed.ts";

/** The numbers of `Register`, by the names in the debug information. */
const NAMES = ["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];
/** The debug information counts from `rsp` before the call, which then writes 8 bytes. */
const CALL_FRAME = 8;

/** null: it is not a general register. */
export function registerOf(name: string): Register | null {
  const register = NAMES.indexOf(name);
  return register < 0 ? null : register;
}

export const nameOfRegister = (register: Register) => NAMES[register]!;

/** Finds the variables of a function by where the code keeps them. */
export class LocalVariables {
  private readonly all: readonly DebugVariable[];

  constructor(debug: DebugFunction | undefined, private readonly types: TypeTable, private readonly frame: number | null) {
    this.all = debug ? [...debug.parameters, ...debug.locals] : [];
  }

  inRegister(register: Register, at: Address): DebugVariable | null {
    const isThere = (place: Place) => place.kind === "register" && registerOf(place.register) === register;
    return this.all.find(({ places }) => places.some(({ range, place }) => isThere(place) && (!range || (at >= range.start && at < range.end)))) ?? null;
  }

  /**
   * The variable that has the byte of the stack at an offset, where it starts, and the type of the part there.
   * Without `at`, anywhere in the function. null: also when several have it, because variables of different
   * blocks can use the same place.
   */
  onStack(offset: number, at: Address | null = null, width: Width = "address"): { variable: DebugVariable; start: number; path: string; type: Typed } | null {
    const all = this.all.flatMap((variable) => variable.places.flatMap(({ range, place }) => {
      const start = this.offsetOf(place);
      if (start === null || variable.type === null || (at !== null && range && (at < range.start || at >= range.end))) return [];
      const part = partAt({ types: this.types, id: variable.type }, offset - start, width);
      return part ? { variable, start, ...part } : [];
    }));
    // The compiler can move an instruction out of the block, so the block only helps to choose.
    const inBlock = at === null ? [] : all.filter(({ variable: { scope } }) => !scope || scope.some(({ start, end }) => at >= start && at < end));
    const found = inBlock.length > 0 ? inBlock : all;
    return found.every(({ variable }) => variable === found[0]!.variable) ? found[0] ?? null : null;
  }

  private offsetOf(place: Place): number | null {
    if (place.kind === "callFrame") return Number(place.offset) + CALL_FRAME;
    return place.kind === "memory" && place.register === "rbp" && this.frame !== null ? this.frame + Number(place.offset) : null;
  }
}
