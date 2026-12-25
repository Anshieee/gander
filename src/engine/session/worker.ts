import { loadDeclarations } from "../declarations/declare.ts";
import type { OpenImage } from "../openImage.ts";
import { spreadDeclarations } from "../spread/spread.ts";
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

/** After these, the types can be other ones. */
const CHANGE_DECLARATIONS: readonly Topic[] = ["declare", "include", "field", "rename", "undo", "redo"];

declare const self: Worker;
const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<Start>) => {
  const early: MessageEvent<Question>[] = []; // the user can type before the file is open
  self.onmessage = (event: MessageEvent<Question>) => void early.push(event);
  const opened = await open(data);
  if ("problem" in opened) return send({ kind: "failed", problem: opened.problem });
  const links = new Links(data.path);
  const session = new Session(opened.image, data.path, links);
  const running = new Running(opened.image, data.path, links, data.folders.cache, (id, question) => send({ kind: "asksRun", id, question }));
  const answerTo = async ({ data: { id, topic, ask } }: MessageEvent<Question>) => {
    const owner = (topic in running ? running : session) as unknown as Record<Topic, (...ask: unknown[]) => unknown>;
    const answer = await owner[topic](...ask);
    send({ kind: "answer", id, answer });
    if (CHANGE_DECLARATIONS.includes(topic)) await useDeclarations(opened.image, session);
  };
  self.onmessage = answerTo;
  for (const event of early) void answerTo(event);
  send({ kind: "opened", hash: opened.hash, refusal: opened.image.edits.refusal, start: session.start(), diagnostics: opened.diagnostics });
  setInterval(() => {
    if (!opened.image.edits.refresh()) return;
    session.refresh();
    send({ kind: "edited" });
    void useDeclarations(opened.image, session);
  }, EDITS_MS);
  await useDeclarations(opened.image, session);
  await analyze(opened.image, session);
  await useDeclarations(opened.image, session); // now all the callers are known
  await opened.saveAnalysis(); // without it, the next time only takes longer
};

async function open({ path, folders, project }: Start): Promise<OpenFile | { problem: string }> {
  try {
    return await openFile(path, folders, project);
  } catch (error) {
    // The file cannot be read. Anything else is a bug and keeps its trace.
    if (!(error instanceof Error && "code" in error)) throw error;
    return { problem: error.message };
  }
}

/** Reads the declarations when they changed, and takes their types to the other functions when all of these are known. */
async function useDeclarations(image: OpenImage, session: Session): Promise<void> {
  const { declarations, functions } = image;
  const { source } = declarations;
  const failed = await loadDeclarations(image);
  if (failed) send({ kind: "declarationsFailed", ...failed });
  const canSpread = functions.result !== null && declarations.types !== null && declarations.spread === null;
  if (canSpread) await doInSteps(spreadDeclarations(image));
  if (!canSpread && declarations.source === source) return;
  session.refresh();
  send({ kind: "edited" });
}

/** Lets the questions in between the steps. */
async function doInSteps(work: Generator<void, void>): Promise<void> {
  for (let done = false; !done;) {
    const start = performance.now();
    while (!done && performance.now() - start < STEP_MS) done = work.next().done ?? false;
    await new Promise((resolve) => setImmediate(resolve));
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
