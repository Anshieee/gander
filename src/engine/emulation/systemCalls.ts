import { integerBytes, integerOf } from "../run/integers.ts";
import { BadAccess, type ProgramMemory } from "./programMemory.ts";

/** What the program uses of the system. */
export interface System {
  memory: ProgramMemory;
  /** Shows bytes to the user. */
  write: (bytes: Uint8Array) => void;
  /** The next bytes that the user gives to the program, at most so many. null: the user did not say what the program reads. */
  read: (count: bigint) => Uint8Array | null;
}

/** What the system does for an emulated program. The arguments are the first three. */
type Answer = (system: System, a: bigint, b: bigint, c: bigint) => Promise<bigint | null>;

/** The errors that Linux gives, as negative numbers. */
const BAD_ADDRESS = -14n, NOT_FOR_TERMINALS = -25n, CANNOT_SEEK = -29n;
/** The input, the output and the errors are a terminal, so the program writes its text at once. */
const isTerminal = (file: bigint) => file <= 2n;
const INPUT = 0n;
const isOutput = (file: bigint) => file === 1n || file === 2n;

const TERMINAL_SETTINGS = 0x5401n, TERMINAL_SIZE = 0x5413n;
const ROWS_AND_COLUMNS = Uint8Array.of(24, 0, 80, 0, 0, 0, 0, 0);
/** What Linux answers to F_GETFD, F_SETFD, F_GETFL and F_SETFL. The terminal is open to read and to write. */
const CONTROL = new Map([[1n, 0n], [2n, 0n], [3n, 2n], [4n, 0n]]);
/** Of what the kernel knows about a signal: the handler, the options, where the handler returns to, and the other signals. */
const ACTION_SIZE = 32;
/** `struct stat` has the kind of the file, and who can use it, at the byte 24. */
const STAT_SIZE = 144, KIND = 24, TERMINAL_KIND = 0o020620n;

const describeTerminal: Answer = async ({ memory }, file, to) => {
  if (!isTerminal(file)) return null;
  const about = new Uint8Array(STAT_SIZE);
  about.set(integerBytes(TERMINAL_KIND).subarray(0, 4), KIND);
  await memory.write(to, about);
  return 0n;
};

/** Where the parts of memory for `readv` and `writev` are. */
async function* partsAt(memory: ProgramMemory, at: bigint, count: bigint): AsyncGenerator<{ start: bigint; size: bigint }, void> {
  for (let i = 0n; i < count; i++) {
    const part = await memory.read(at + i * 16n, 16n);
    yield { start: integerOf(part), size: integerOf(part.subarray(8)) };
  }
}

const ANSWERS: Record<string, Answer> = {
  write: async ({ memory, write }, file, from, size) => {
    if (!isOutput(file)) return null;
    write(await memory.read(from, size));
    return size;
  },
  writev: async ({ memory, write }, file, parts, count) => {
    if (!isOutput(file)) return null;
    let written = 0n;
    for await (const { start, size } of partsAt(memory, parts, count)) {
      write(await memory.read(start, size));
      written += size;
    }
    return written;
  },
  read: async ({ memory, read }, file, to, size) => {
    const bytes = file === INPUT ? read(size) : null;
    if (bytes === null) return null;
    await memory.write(to, bytes);
    return BigInt(bytes.length);
  },
  readv: async ({ memory, read }, file, parts, count) => {
    if (file !== INPUT) return null;
    let done = 0n;
    for await (const { start, size } of partsAt(memory, parts, count)) {
      const bytes = read(size);
      if (bytes === null) return null;
      await memory.write(start, bytes);
      done += BigInt(bytes.length);
      if (BigInt(bytes.length) < size) break;
    }
    return done;
  },
  fstat: describeTerminal,
  newfstatat: async (system, file, path, to) => ((await system.memory.readText(path)).length === 0 ? describeTerminal(system, file, to, 0n) : null),
  ioctl: async ({ memory }, file, what, to) => {
    if (!isTerminal(file) || (what !== TERMINAL_SETTINGS && what !== TERMINAL_SIZE)) return isTerminal(file) ? NOT_FOR_TERMINALS : null;
    if (what === TERMINAL_SIZE) await memory.write(to, ROWS_AND_COLUMNS);
    return 0n;
  },
  lseek: async (_, file) => (isTerminal(file) ? CANNOT_SEEK : null),
  close: async (_, file) => (isTerminal(file) ? 0n : null),
  // Each `what` is a question about the file, or a change that nobody sees.
  fcntl: async (_, file, what) => (isTerminal(file) ? CONTROL.get(what) ?? null : null),
  // No signal comes, so what the program does with them does not matter.
  alarm: async () => 0n,
  rt_sigaction: async ({ memory }, _signal, _action, old) => {
    if (old !== 0n) await memory.write(old, new Uint8Array(ACTION_SIZE));
    return 0n;
  },
  rt_sigprocmask: async ({ memory }, _how, _set, old) => {
    if (old !== 0n) await memory.write(old, integerBytes(0n));
    return 0n;
  },
};

/** Does what Linux does. null: gander does not know what it does. */
export async function answerSystemCall(name: string, system: System, [a, b, c]: readonly [bigint, bigint, bigint]): Promise<bigint | null> {
  if (!Object.hasOwn(ANSWERS, name)) return null;
  try {
    return await ANSWERS[name]!(system, a, b, c);
  } catch (error) {
    if (!(error instanceof BadAccess)) throw error;
    return BAD_ADDRESS;
  }
}
