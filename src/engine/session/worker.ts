import type { OpenImage } from "../openImage.ts";
import { userFolders } from "../storage/folders.ts";
import { type OpenFile, openFile } from "../storage/openFile.ts";
import type { Question, WorkerMessage } from "./protocol.ts";
import { Session } from "./session.ts";

/** How long the analysis works before it looks for questions. A key must have its answer in 16 ms. */
const STEP_MS = 6;
const PROGRESS_MS = 200;

declare const self: Worker;
const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = async ({ data: path }: MessageEvent<string>) => {
  const opened = await open(path);
  if ("problem" in opened) return send({ kind: "failed", problem: opened.problem });
  const session = new Session(opened.image);
  self.onmessage = ({ data: { id, topic, ask } }: MessageEvent<Question>) => {
    const answer = (session[topic] as (...ask: unknown[]) => unknown)(...ask);
    send({ kind: "answer", id, answer });
  };
  send({ kind: "opened", start: session.start(), diagnostics: opened.diagnostics });
  await analyze(opened.image, session);
  await opened.saveAnalysis(); // without it, the next time only takes longer
};

async function open(path: string): Promise<OpenFile | { problem: string }> {
  try {
    return await openFile(path, userFolders());
  } catch (error) {
    // The file cannot be read. Anything else is a bug and keeps its trace.
    if (!(error instanceof Error && "code" in error)) throw error;
    return { problem: error.message };
  }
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
