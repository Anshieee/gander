import type { OpenImage } from "../openImage.ts";
import { type OpenFile, openFile } from "../storage/openFile.ts";
import { Links } from "./links.ts";
import type { Question, Start, Topic, WorkerMessage } from "./protocol.ts";
import { Running } from "./running.ts";
import { Session } from "./session.ts";

/** How long the analysis works before it looks for questions. A key must have its answer in 16 ms. */
const STEP_MS = 6;
const PROGRESS_MS = 200;
/** How often to look for the edits of other ganders. */
const EDITS_MS = 500;

declare const self: Worker;
const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<Start>) => {
  const opened = await open(data);
  if ("problem" in opened) return send({ kind: "failed", problem: opened.problem });
  const links = new Links(data.path);
  const session = new Session(opened.image, data.path, links);
  const running = new Running(opened.image, data.path, links, data.folders.cache, (id, question) => send({ kind: "asksRun", id, question }));
  self.onmessage = async ({ data: { id, topic, ask } }: MessageEvent<Question>) => {
    const owner = (topic in running ? running : session) as unknown as Record<Topic, (...ask: unknown[]) => unknown>;
    const answer = await owner[topic](...ask);
    send({ kind: "answer", id, answer });
  };
  send({ kind: "opened", hash: opened.hash, start: session.start(), diagnostics: opened.diagnostics });
  setInterval(() => {
    if (!opened.image.edits.refresh()) return;
    session.refresh();
    send({ kind: "edited" });
  }, EDITS_MS);
  await analyze(opened.image, session);
  await opened.saveAnalysis(); // without it, the next time only takes longer
};

async function open({ path, folders }: Start): Promise<OpenFile | { problem: string }> {
  try {
    return await openFile(path, folders);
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
