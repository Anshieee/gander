/** LLVM writes some numbers of 64 bits with a sign, and others without one. */
export const number = (value: unknown) => BigInt.asUintN(64, BigInt(value as number)).toString(16);

/** What a program of LLVM writes. */
export async function run(command: string[]): Promise<string> {
  const child = Bun.spawn(command, { stdout: "pipe", stderr: "ignore" });
  const text = await new Response(child.stdout).text();
  await child.exited;
  return text;
}
