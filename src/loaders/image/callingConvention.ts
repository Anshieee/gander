/**
 * How a function that is not like the ones of C takes its arguments. "goRegisters": the code that Go compiles since 1.17.
 * "goStack": all of them on the stack, as in older versions and in the assembly of Go.
 */
export type CallingConvention = "goRegisters" | "goStack";
