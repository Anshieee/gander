import NUMBERS from "./systemCalls.json"; // from asm/unistd_64.h of Linux

const names = new Map(Object.entries(NUMBERS).map(([name, number]) => [number, name]));

/** The number of a system call of Linux for x86-64, such as 42 for `connect`. */
export const systemCallNumber = (name: string): number | null => (Object.hasOwn(NUMBERS, name) ? NUMBERS[name as keyof typeof NUMBERS] : null);

export const systemCallName = (number: number) => names.get(number) ?? `system call ${number}`;
