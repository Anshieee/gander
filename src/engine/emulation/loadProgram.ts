import type { Target } from "../../debugger/index.ts";
import type { Image, Mapping } from "../../loaders/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { Memory } from "../memory.ts";
import type { OpenImage } from "../openImage.ts";
import { integerBytes } from "../run/integers.ts";
import { GOROUTINE, GOROUTINE_SIZE, importAddress, LIBC, STACK, STACK_SIZE, startOfThreadData, THREAD, THREAD_SIZE } from "./layout.ts";
import { type OwnLibc, THREAD_NAME } from "./ownLibc.ts";

const POINTER_SIZE = 8;
const PAGE = 0x1000n;
const DATA = { read: true, write: true, execute: false };

/**
 * Puts the image in the memory of the target, `base` after its own addresses, with a stack. `chosen`: what each function that chooses gives back.
 * `libc`: the one that it uses. false: the image is damaged.
 */
export async function loadProgram({ image, memory }: Pick<OpenImage, "image" | "memory">, target: Target, base: bigint, chosen: ReadonlyMap<Address, Address>, libc: OwnLibc | null): Promise<boolean> {
  const program = new Placed(image, memory, base);
  const library = libc && new Placed(libc.image, libc.memory, LIBC);
  for (const { slot, resolver } of image.choices) {
    const found = chosen.get(resolver);
    if (found !== undefined) program.write(slot, found + base);
  }
  for (const [i, { name, kind, slots, optional }] of image.imports.entries()) {
    const data = kind === "function" ? undefined : libc?.data.get(name);
    // The code asks if an optional import exists. When nobody has it, it does not.
    const to = data ? data.address + LIBC : optional && !libc?.functions.has(name) ? 0n : importAddress(i);
    for (const slot of slots) program.write(slot, to);
  }
  for (const place of image.threadSlots) {
    program.write(place.slot, "value" in place ? place.value : importAddress(image.imports.findIndex(({ name }) => name === place.importName)) - THREAD);
  }
  if (libc && library) {
    for (const [i, { slots }] of libc.image.imports.entries()) for (const slot of slots) library.write(slot, importAddress(image.imports.length + i));
    for (const { at, name, size } of image.copies) {
      const data = libc.data.get(name);
      if (!data) continue;
      program.writeBytes(at, library.read(data.address, Number(size < data.size ? size : data.size)));
      for (const pointer of libc.image.pointers) if (pointer.to === data.address) library.write(pointer.at, at + base);
    }
  }

  const steps = [
    target.emulator.map(address(STACK), STACK_SIZE, DATA),
    target.emulator.map(address(THREAD), THREAD_SIZE, DATA), target.setRegister("fs_base", integerBytes(THREAD)),
  ];
  const ofLibc = libc?.data.get(THREAD_NAME);
  if (library && ofLibc) steps.push(target.write(address(THREAD), library.read(ofLibc.address, Number(ofLibc.size))));
  for (const offset of [0n, 16n]) steps.push(target.write(address(THREAD + offset), integerBytes(THREAD))); // code finds its thread at both places
  const thread = image.threadData;
  const start = startOfThreadData(image);
  if (thread && start !== null) {
    steps.push(target.emulator.map(start, thread.distance, DATA));
    // The first values can be pointers, which `program` already has.
    if (thread.initialized > 0n) steps.push(target.write(start, program.read(thread.start, Number(thread.initialized))));
  }
  return (await Promise.all([...steps, ...program.load(target), ...(library?.load(target) ?? [])])).every(Boolean);
}

/** The bytes of an image as the system has them after it loads the image, `base` after its own addresses. */
class Placed {
  private readonly parts: { address: Address; bytes: Uint8Array }[];
  /** For places that the file has no bytes for. */
  private readonly late: { address: Address; bytes: Uint8Array }[] = [];

  constructor(private readonly image: Image, memory: Memory, private readonly base: bigint) {
    this.parts = image.mappings.map((mapping) => ({ address: mapping.address, bytes: Uint8Array.from(memory.read(mapping.address, Number(mapping.size))) }));
    for (const { at, to } of image.pointers) this.write(at, to + base);
  }

  write(at: Address, value: bigint): void {
    this.writeBytes(at, integerBytes(value));
  }

  writeBytes(at: Address, bytes: Uint8Array): void {
    const part = this.parts.find((part) => at >= part.address && at + BigInt(bytes.length) <= part.address + BigInt(part.bytes.length));
    if (part) part.bytes.set(bytes, Number(at - part.address));
    else this.late.push({ address: at, bytes });
  }

  /** Fewer bytes when the file does not have all. */
  read(at: Address, size: number): Uint8Array {
    const part = this.parts.find((part) => at >= part.address && at < part.address + BigInt(part.bytes.length));
    return part ? part.bytes.subarray(Number(at - part.address), Number(at - part.address) + size) : new Uint8Array();
  }

  load(target: Target): Promise<boolean>[] {
    const maps = this.image.mappings.map((mapping) => this.map(target, mapping));
    const writes = [...this.parts, ...this.late].filter(({ bytes }) => bytes.length > 0).map(({ address: at, bytes }) => target.write(address(at + this.base), bytes));
    return [...maps, ...writes];
  }

  /** The program can use whole pages, as in a real system. */
  private map(target: Target, { address: at, size, permissions }: Mapping): Promise<boolean> {
    const start = at - (at % PAGE);
    const end = at + size + PAGE - 1n;
    return target.emulator.map(address(start + this.base), end - (end % PAGE) - start, permissions);
  }
}

/** A function of Go has its goroutine in r14. After code with another convention, it takes it from the 8 bytes before the thread. */
export async function addGoroutine(target: Target): Promise<void> {
  await target.emulator.map(address(GOROUTINE), GOROUTINE_SIZE, DATA);
  await target.emulator.map(address(THREAD - GOROUTINE_SIZE), GOROUTINE_SIZE, DATA);
  await target.write(address(THREAD - BigInt(POINTER_SIZE)), integerBytes(GOROUTINE));
  await target.setRegister("r14", integerBytes(GOROUTINE));
}
