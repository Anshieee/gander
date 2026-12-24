import type { StopReason } from "../../debugger/index.ts";

/** The names of the signals, by the numbers of GDB. */
const NAMES: Record<number, string> = {
  1: "SIGHUP", 2: "SIGINT", 3: "SIGQUIT", 4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 8: "SIGFPE", 9: "SIGKILL", 10: "SIGBUS", 11: "SIGSEGV", 12: "SIGSYS",
  13: "SIGPIPE", 14: "SIGALRM", 15: "SIGTERM", 16: "SIGURG", 17: "SIGSTOP", 18: "SIGTSTP", 20: "SIGCHLD", 23: "SIGIO", 24: "SIGXCPU", 25: "SIGXFSZ",
  26: "SIGVTALRM", 27: "SIGPROF", 28: "SIGWINCH", 30: "SIGUSR1", 31: "SIGUSR2",
};

export const signalName = (signal: number) => NAMES[signal] ?? `signal ${signal}`;

/** The one of ctrl+c. */
export const INTERRUPT = 2;
/** The one of `int3`. */
export const TRAP = 5;

/** Programs use these for normal things, and gdb does not stop for them. */
export const NORMAL_SIGNALS = [14, 16, 20, 23, 26, 27, 28];

export const isNormalSignal = (reason: StopReason) => reason.kind === "signal" && NORMAL_SIGNALS.includes(reason.signal);

/** Those with the address of the memory that the instruction used. */
export const MEMORY_SIGNALS: ReadonlySet<number> = new Set([10, 11]);

/** Where siginfo says who sent the signal, and the values for `int3`, `kill` and `raise`. A debugger has others for its breakpoints and steps. */
const CODE = 8;
const OF_PROGRAM = [0x80, 0, -6];

/** false: the signal is about something that the debugger did. */
export const isOfProgram = (siginfo: Uint8Array) => siginfo.length >= CODE + 4 && OF_PROGRAM.includes(Buffer.from(siginfo).readInt32LE(CODE));
