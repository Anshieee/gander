import type { Target } from "../../debugger/index.ts";
import { type Address, address } from "../../shared/index.ts";
import type { OpenImage } from "../openImage.ts";
import { integerBytes } from "../run/integers.ts";
import { GOROUTINE, GOROUTINE_SIZE, HEAP, HEAP_END, importAddress, OWN, OWN_SIZE, STACK, STACK_SIZE, startOfThreadData, THREAD, THREAD_SIZE } from "./layout.ts";

const POINTER_SIZE = 8;
const DATA = { read: true, write: true, execute: false };

/** Puts the image in the memory of the target, `base` after its own addresses, with a stack. `chosen`: what each function that chooses gives back. false: the image is damaged. */
export async function loadProgram({ image, memory }: OpenImage, target: Target, base: bigint, chosen: ReadonlyMap<Address, Address>): Promise<boolean> {
  // The system writes these when it loads the image.
  const written = new Map(image.pointers.map(({ at, to }) => [at, to + base]));
  for (const { slot, resolver } of image.choices) {
    const found = chosen.get(resolver);
    if (found !== undefined) written.set(slot, found + base);
  }
  for (const [i, { slots, optional }] of image.imports.entries()) {
    // The code asks if an optional import exists. Here it does not.
    for (const slot of slots) written.set(slot, optional ? 0n : importAddress(i));
  }
  for (const place of image.threadSlots) {
    const value = "value" in place ? place.value : importAddress(image.imports.findIndex(({ name }) => name === place.importName)) - THREAD;
    written.set(place.slot, value);
  }
  const parts = image.mappings.map((mapping) => ({ mapping, bytes: Uint8Array.from(memory.read(mapping.address, Number(mapping.size))) }));
  const late: [at: Address, value: bigint][] = [];
  for (const [at, value] of written) {
    const part = parts.find(({ mapping, bytes }) => at >= mapping.address && at + BigInt(POINTER_SIZE) <= mapping.address + BigInt(bytes.length));
    if (part) new DataView(part.bytes.buffer).setBigUint64(Number(at - part.mapping.address), BigInt.asUintN(64, value), true);
    else late.push([at, value]); // the file has no bytes for it
  }

  const steps = [
    target.map(address(STACK), STACK_SIZE, DATA), target.map(OWN, OWN_SIZE, DATA), target.write(HEAP_END, integerBytes(HEAP)),
    target.map(address(THREAD), THREAD_SIZE, DATA), target.setRegister("fs_base", integerBytes(THREAD)),
    ...[0n, 16n].map((offset) => target.write(address(THREAD + offset), integerBytes(THREAD))), // code finds its thread at both places
  ];
  const thread = image.threadData;
  const start = startOfThreadData(image);
  if (thread && start !== null) {
    steps.push(target.map(start, thread.distance, DATA));
    // The first values can be pointers, which already have their address in `parts`.
    const part = parts.find(({ mapping, bytes }) => thread.start >= mapping.address && thread.start < mapping.address + BigInt(bytes.length));
    const from = part ? Number(thread.start - part.mapping.address) : 0;
    if (part && thread.initialized > 0n) steps.push(target.write(start, part.bytes.subarray(from, from + Number(thread.initialized))));
  }
  for (const { mapping, bytes } of parts) {
    steps.push(target.map(address(mapping.address + base), mapping.size, mapping.permissions));
    if (bytes.length > 0) steps.push(target.write(address(mapping.address + base), bytes));
  }
  for (const [at, value] of late) steps.push(target.write(address(at + base), integerBytes(value)));
  return (await Promise.all(steps)).every(Boolean);
}

/** A function of Go has its goroutine in r14. After code with another convention, it takes it from the 8 bytes before the thread. */
export async function addGoroutine(target: Target): Promise<void> {
  await target.map(address(GOROUTINE), GOROUTINE_SIZE, DATA);
  await target.map(address(THREAD - GOROUTINE_SIZE), GOROUTINE_SIZE, DATA);
  await target.write(address(THREAD - BigInt(POINTER_SIZE)), integerBytes(GOROUTINE));
  await target.setRegister("r14", integerBytes(GOROUTINE));
}
