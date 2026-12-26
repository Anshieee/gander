import type { ImageSymbol, Import } from "../../loaders/index.ts";

const NAMES = new Set([
  "abort", "exit", "_exit", "_Exit", "quick_exit", "pthread_exit", "longjmp", "siglongjmp", "_longjmp", "__longjmp_chk",
  "__libc_start_main", "__stack_chk_fail", "__chk_fail", "__fortify_fail", "__assert_fail", "__assert_perror_fail",
  "__cxa_throw", "__cxa_rethrow", "__cxa_bad_cast", "__cxa_bad_typeid", "__cxa_throw_bad_array_new_length",
  "__cxa_pure_virtual", "__cxa_call_unexpected", "__cxa_call_terminate", "_Unwind_Resume", "_ZSt9terminatev",
]);

/** The ones of BSD that a program can also use for its own functions. */
const BSD_NAMES = new Set(["err", "errx", "verr", "verrx"]);

const THROWS = /^_ZSt\d+__throw_/;

/** What `core` of Rust calls to panic, with both ways to write its names. `std::panicking` has functions that return. */
const PANICS = /^_(?:ZN|RN\w*_)4core(?:9panicking\d+(?:panic|assert_failed|unreachable_display)|6(?:option|result)\d+(?:unwrap|expect)_failed|(?:5slice|3str).*_fail)/;

/**
 * What ends a goroutine or the program in Go. Their code has a `ret` that never runs, so gander cannot see it. The others, such as
 * `runtime.panicdivide`, end in one of these.
 */
const GO_ENDS = /^runtime\.(?:throw|fatal|fatalthrow|fatalpanic|gopanic|dopanic|goexit1|exit|abort)(?:\.abi0)?$/;

/** The code after a call to one of these does not run. */
export function importNeverReturns({ name }: Import): boolean {
  return NAMES.has(name) || BSD_NAMES.has(name) || THROWS.test(name);
}

/**
 * The same for a function that is in the file. A program can have its own `err` that returns, and also a local `exit`, so only the
 * names count that the program cannot use.
 */
export function nameNeverReturns({ name, kind, binding }: ImageSymbol): boolean {
  if (kind !== "function") return false;
  if (PANICS.test(name) || THROWS.test(name) || GO_ENDS.test(name)) return true;
  return NAMES.has(name) && (name.startsWith("_") || binding !== "local");
}
