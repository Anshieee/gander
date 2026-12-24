import { openDecoder } from "../../decoder/index.ts";
import { loadImage, readDebugInfo } from "../../loaders/index.ts";
import { type OpenImage, openImage } from "../openImage.ts";
import type { Question, WorkerMessage } from "./protocol.ts";
import { Session } from "./session.ts";

/** How long the analysis works before it looks for questions. A key must have its answer in 16 ms. */
const STEP_MS = 6;
const PROGRESS_MS = 200;

declare const self: Worker;
const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = async ({ data: path }: MessageEvent<string>) => {
  const opened = await open(path);
  if (typeof opened === "string") return send({ kind: "failed", problem: opened });
  const session = new Session(opened);
  self.onmessage = ({ data: { id, topic, ask } }: MessageEvent<Question>) => {
    const answer = (session[topic] as (...ask: unknown[]) => unknown)(...ask);
    send({ kind: "answer", id, answer });
  };
  send({ kind: "opened", start: session.start(), diagnostics: [...opened.image.diagnostics, ...opened.debug.diagnostics] });
  await analyze(opened, session);
};

async function open(path: string): Promise<OpenImage | string> {
  let bytes: Uint8Array;
  try {
    bytes = await Bun.file(path).bytes();
  } catch (error) {
    return (error as Error).message;
  }
  const result = loadImage(bytes);
  if (result.kind === "unsupported") return result.reason;
  return openImage(await openDecoder(), result.image, await readDebugInfo(result.image, bytes), bytes);
}

async function analyze({ functions }: OpenImage, session: Session): Promise<void> {
  const discovery = functions.discover();
  let reported = performance.now();
  for (let done = false; !done;) {
    const start = performance.now();
    while (!done && performance.now() - start < STEP_MS) done = discovery.next().done ?? false;
    if (done || performance.now() - reported > PROGRESS_MS) {
      session.refresh();
      send({ kind: "progress", progress: { functions: functions.count, done } });
      reported = performance.now();
    }
    await new Promise((resolve) => setImmediate(resolve)); // lets the questions in
  }
}
