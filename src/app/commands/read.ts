import { isAddressText, type MemoryQuestion, type OpenImage, parseMemoryRequest, READ_EXAMPLES } from "../../engine/index.ts";
import type { Problem } from "./command.ts";
import { findAddress } from "./findAddress.ts";

/** How many bytes to read when neither the user nor the file says it. */
const READ_SIZE = 32;

/** Reads `rsi:32`, `counter`, `table+0x10:8` or `0x4040:8`. As in `--at`, a place of the open file is the same one in the process. Another number is an address of the process. */
export function findRead(opened: OpenImage, path: string, question: string): MemoryQuestion | Problem {
  const request = parseMemoryRequest(question);
  if ("problem" in request) return request;
  const { text } = request;
  const isOfProcess = isAddressText(text);
  // A register has its name before anything in the file.
  const found = isOfProcess && !/^\d/.test(text) ? null : findAddress(opened, text);
  if (found === null || (typeof found === "object" && isOfProcess)) return { ...request, at: null, size: request.size ?? `${READ_SIZE}` };
  if (typeof found === "object") return { problem: `${found.problem}. ${READ_EXAMPLES}` };
  const variable = opened.variables.at(found);
  const size = (variable?.address === found ? variable.size : opened.names.sizeAt(found)) || READ_SIZE;
  return { ...request, at: { path, address: found }, size: request.size ?? `${size}` };
}
