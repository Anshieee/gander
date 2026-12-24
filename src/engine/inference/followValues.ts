import type { Instruction, Operand, Register } from "../../decoder/index.ts";
import type { Address } from "../../shared/index.ts";
import type { CodeFunction } from "../discovery/function.ts";
import type { OpenImage } from "../openImage.ts";
import type { Signature } from "../signatures/signatures.ts";
import { type Argument, argumentsOf, CHANGED_BY_CALLS, RESULT } from "./convention.ts";
import { readGraph } from "./graph.ts";
import { createNode, type Node, type Source } from "./node.ts";
import { copyState, mergeStates, RBP, REGISTERS, RSP, type State } from "./state.ts";
import { pointedBy, sizeOfTyped } from "./typed.ts";

/** What an instruction uses. */
export interface Step {
  instruction: Instruction;
  /** The registers of its operand in memory. null: it has none. */
  base: Node | null;
  /** For a call: each argument, and the instruction that puts it in its register. */
  arguments: readonly (Argument & { value: Node; writtenBy: Address | null })[];
}

export interface ValueFlow {
  steps: ReadonlyMap<Address, Step>;
  /** In the order in which the code makes them. */
  nodes: readonly Node[];
  /** The addresses of places in the stack that the code uses, by offset. */
  stackAddresses: ReadonlyMap<number, Node>;
  /** The offset that `rbp` has as the base of the frame. null: the function uses it for other things. */
  frame: number | null;
}

/** Real functions need 2 or 3. */
const MAX_ROUNDS = 20;

/** Follows the values of a function through registers and the stack, on all its paths. */
export function followValues(open: OpenImage, entry: CodeFunction): ValueFlow {
  return new Follower(open, entry).run();
}

class Follower {
  private readonly steps = new Map<Address, Step>();
  /** By the place that makes them, so that a second look at the same code gives the same ones. */
  private readonly nodes = new Map<string, Node>();
  private readonly stackAddresses = new Map<number, Node>();
  private readonly signatures = new Map<Address, Signature>();
  private frame: number | null = null;

  constructor(private readonly open: OpenImage, private readonly entry: CodeFunction) {
    for (const { from, to } of entry.calls) {
      const signature = to.kind === "function" ? open.signatures.at(to.address) : to.kind === "import" ? open.signatures.ofImport(to.import) : null;
      if (signature) this.signatures.set(from, signature);
    }
  }

  run(): ValueFlow {
    const blocks = readGraph(this.open.code, this.open.functions, this.entry);
    const after: (State | undefined)[] = [];
    let changed = new Set(blocks.keys());
    for (let round = 0; round < MAX_ROUNDS && changed.size > 0; round++) {
      const next = new Set<number>();
      blocks.forEach(({ first, before, instructions }, i) => {
        if (!changed.has(i) && !before.some((block) => next.has(block))) return;
        const states = before.flatMap((block) => after[block] ?? []);
        if (first === this.entry.address) states.unshift(this.atStart());
        const state = states.length === 0 ? this.withoutPast(first) : mergeStates(states, (place, values) => this.join(`${first} ${place}`, values));
        for (const { address, instruction } of instructions) this.apply(state, address, instruction);
        if (!after[i] || !isSame(after[i], state)) next.add(i);
        after[i] = state;
      });
      // The blocks after a jump back were done before what they depend on.
      changed = new Set([...blocks.keys()].filter((i) => blocks[i]!.before.some((block) => next.has(block) && block >= i)));
    }
    for (const step of this.steps.values()) for (const { type, value } of step.arguments) if (type) value.claims.push(type);
    return { steps: this.steps, nodes: [...this.nodes.values()], stackAddresses: this.stackAddresses, frame: this.frame };
  }

  private atStart(): State {
    const state = this.withoutPast(this.entry.address);
    state.registers[RSP] = this.stackAddress(0);
    const signature = this.open.signatures.at(this.entry.address);
    for (const { register, name, type } of signature ? argumentsOf(signature) : []) {
      const node = state.registers[register]!;
      node.name = name;
      node.declared = type;
    }
    return state;
  }

  /** The state where nothing is known, such as after an exception. */
  private withoutPast(at: Address): State {
    return {
      registers: Array.from({ length: REGISTERS }, (_, register) => this.node(`${at} start ${register}`)),
      writtenBy: Array.from({ length: REGISTERS }, () => null), stack: new Map(),
    };
  }

  private apply(state: State, address: Address, instruction: Instruction): void {
    const { operation, access, writes, flow } = instruction;
    const operand = access ?? (operation.kind === "address" ? operation.of : null);
    const signature = this.signatures.get(address);
    const step: Step = {
      instruction, base: operand && operand.base !== null ? state.registers[operand.base]! : null,
      arguments: signature ? argumentsOf(signature).map((argument) => ({ ...argument, value: state.registers[argument.register]!, writtenBy: state.writtenBy[argument.register]! })) : [],
    };
    this.steps.set(address, step);

    const result = this.resultOf(state, address, instruction);
    const movedStack = (writes >> RSP) & 1 ? this.moveStack(state, address, instruction) : null;
    const write = (register: Register, node: Node) => {
      state.registers[register] = node;
      state.writtenBy[register] = address;
    };
    if (flow.kind === "call") {
      this.forgetWhatCallsWrite(state, step);
      for (const register of CHANGED_BY_CALLS) write(register, this.node(`${address} ${register}`));
      const returned = signature?.function.returns;
      if (returned != null) state.registers[RESULT]!.claims = [{ types: signature!.types, id: returned }];
      return;
    }
    for (let register = 0; writes >> register; register++) {
      if ((writes >> register) & 1 && register !== RSP && register !== result?.register) write(register, this.node(`${address} ${register}`));
    }
    if (movedStack) state.registers[RSP] = movedStack;
    if (result) write(result.register, result.node);
    if (operation.kind === "store" || operation.kind === "push") {
      const slot = operation.kind === "push" ? offsetOf(state.registers[RSP]!) : this.slotOf(state, operation.at);
      const value = operation.from === null ? null : state.registers[operation.from]!;
      if (slot !== null) state.stack.set(slot, value ?? this.node(`${address} stored`));
    }
  }

  /** The value that an instruction puts in a register, when its operation says which one. */
  private resultOf(state: State, address: Address, { operation, memory }: Instruction): { register: Register; node: Node } | null {
    const made = (register: Register, source: Source) => ({ register, node: this.node(`${address} ${register}`, source) });
    switch (operation.kind) {
      case "copy": {
        const node = state.registers[operation.from]!;
        if (operation.to === RBP && offsetOf(node) !== null) this.frame ??= offsetOf(node);
        return operation.to === RSP ? null : { register: operation.to, node };
      }
      case "load": {
        const { to, from, width } = operation;
        if (from.base === null) return memory === null ? null : made(to, this.readGlobal(memory, width));
        const slot = this.slotOf(state, from);
        if (slot !== null) return { register: to, node: this.readSlot(state, slot, address) };
        return made(to, { kind: "load", base: state.registers[from.base]!, offset: Number(from.displacement), scaled: from.index === null ? null : from.scale, width });
      }
      case "address": {
        const { to, of } = operation;
        if (of.base === null) {
          const at = memory ?? (this.open.image.fixedAddress && of.index === null ? of.displacement as Address : null);
          return at === null ? null : made(to, { kind: "globalAddress", at });
        }
        const slot = this.slotOf(state, of);
        if (slot !== null) return { register: to, node: this.stackAddress(slot) };
        return made(to, { kind: "address", base: state.registers[of.base]!, offset: Number(of.displacement), scaled: of.index === null ? null : of.scale });
      }
      case "addNumber": {
        if (operation.register === RSP) return null;
        const base = state.registers[operation.register]!;
        const slot = offsetOf(base);
        if (slot !== null) return { register: operation.register, node: this.stackAddress(slot + Number(operation.number)) };
        return made(operation.register, { kind: "address", base, offset: Number(operation.number), scaled: null });
      }
      case "pop": {
        const slot = offsetOf(state.registers[RSP]!);
        return slot === null || operation.register === RSP ? null : { register: operation.register, node: this.readSlot(state, slot, address) };
      }
      case "leave": {
        const frame = offsetOf(state.registers[RBP]!);
        return frame === null ? null : { register: RBP, node: this.readSlot(state, frame, address) };
      }
      default: return null;
    }
  }

  private readGlobal(at: Address, width: number): Source {
    const { memory, variables } = this.open;
    // The linker makes places with the address of a variable, so that the code of a library does not have it.
    const isFromLinker = memory.hasPointer(at) && variables.at(at) === null;
    return isFromLinker ? { kind: "globalAddress", at: memory.readPointer(at)! } : { kind: "global", at, width };
  }

  /** The value of rsp after an instruction that changes it. */
  private moveStack(state: State, address: Address, { operation }: Instruction): Node {
    const now = offsetOf(state.registers[RSP]!);
    const to = (offset: number | null) => (offset === null ? this.node(`${address} rsp`) : this.stackAddress(offset));
    switch (operation.kind) {
      case "push": return to(now === null ? null : now - 8);
      case "pop": return to(now === null ? null : now + 8);
      case "addNumber": return to(now === null ? null : now + Number(operation.number));
      case "copy": return state.registers[operation.from]!;
      case "address": return to(this.slotOf(state, operation.of));
      case "leave": {
        const frame = offsetOf(state.registers[RBP]!);
        return to(frame === null ? null : frame + 8);
      }
      // `and rsp, -16`: at the start of a function, rsp is 8 more than a multiple of 16.
      case "mask": return to(now === null || operation.with >= 0n ? null : Number(BigInt(now - 8) & operation.with) + 8);
      default: return to(null);
    }
  }

  /** A call can write where one of its arguments points. */
  private forgetWhatCallsWrite(state: State, { arguments: all }: Step): void {
    for (const { type, value } of all) {
      const from = offsetOf(value);
      if (from === null) continue;
      const target = type && pointedBy(type);
      const end = from + ((target && sizeOfTyped(target)) ?? 8);
      for (const offset of state.stack.keys()) if (offset >= from && offset < end) state.stack.delete(offset);
    }
  }

  private readSlot(state: State, offset: number, address: Address): Node {
    let node = state.stack.get(offset);
    if (!node) state.stack.set(offset, node = this.node(`${address} slot`, { kind: "stackSlot", offset }));
    node.slot ??= offset;
    return node;
  }

  /** The place in the stack that an operand means. null: it is not one, or it depends on an index. */
  private slotOf(state: State, { base, index, displacement }: Operand): number | null {
    const start = base === null || index !== null ? null : offsetOf(state.registers[base]!);
    return start === null ? null : start + Number(displacement);
  }

  private stackAddress(offset: number): Node {
    let node = this.stackAddresses.get(offset);
    if (!node) this.stackAddresses.set(offset, node = createNode({ kind: "stackAddress", offset }));
    return node;
  }

  /** The value at a place where paths with different ones meet. In a loop, one of them can be this same value. */
  private join(place: string, all: readonly Node[]): Node {
    const node = this.node(place);
    node.source = { kind: "oneOf", values: new Set(all.filter((other) => other !== node)) };
    return node;
  }

  private node(key: string, source: Source = { kind: "unknown" }): Node {
    let node = this.nodes.get(key);
    if (!node) this.nodes.set(key, node = createNode(source));
    node.source = source;
    return node;
  }
}

export const offsetOf = ({ source }: Node) => (source.kind === "stackAddress" ? source.offset : null);

function isSame(a: State, b: State): boolean {
  return a.registers.every((node, i) => node === b.registers[i] && a.writtenBy[i] === b.writtenBy[i]) && a.stack.size === b.stack.size && [...a.stack].every(([offset, node]) => b.stack.get(offset) === node);
}
