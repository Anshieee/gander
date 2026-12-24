import type { Import } from "../../loaders/index.ts";

const NAMES = new Set([
  "abort", "exit", "_exit", "_Exit", "quick_exit", "pthread_exit", "longjmp", "siglongjmp", "_longjmp", "__longjmp_chk",
  "err", "errx", "verr", "verrx",
  "__libc_start_main", "__stack_chk_fail", "__chk_fail", "__fortify_fail", "__assert_fail", "__assert_perror_fail",
  "__cxa_throw", "__cxa_rethrow", "__cxa_bad_cast", "__cxa_bad_typeid", "__cxa_throw_bad_array_new_length",
  "__cxa_pure_virtual", "__cxa_call_unexpected", "__cxa_call_terminate", "_Unwind_Resume", "_ZSt9terminatev",
]);

/** The code after a call to one of these does not run. */
export function importNeverReturns({ name }: Import): boolean {
  return NAMES.has(name) || /^_ZSt\d+__throw_/.test(name);
}
