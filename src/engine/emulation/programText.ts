import type { Target } from "../../debugger/index.ts";
import { address } from "../../shared/index.ts";
import { textIn } from "../run/liveValues.ts";

/** The text at an address of the program, without its zero. `limit`: how many bytes to look at. null: the memory does not exist, or it has something else. */
export async function readText(target: Target, at: bigint, limit: number): Promise<string | null> {
  const left = 0x1000 - Number(at % 0x1000n);
  const first = await target.read(address(at), Math.min(limit, left)); // the next page can be of nobody
  if (!first) return null;
  const rest = first.includes(0) || limit <= left ? null : await target.read(address(at + BigInt(left)), limit - left);
  const bytes = rest ? Buffer.concat([first, rest]) : first;
  const end = bytes.indexOf(0);
  return textIn(end < 0 ? bytes : bytes.subarray(0, end));
}
